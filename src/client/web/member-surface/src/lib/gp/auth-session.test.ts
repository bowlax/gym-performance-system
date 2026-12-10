import { describe, expect, test } from "bun:test";
import {
  assertCleanRedirectLocation,
  buildBrokerAuthorizeUrl,
  isDeviceMemberId,
  sessionFromBrokerRedeemJson,
  sessionNeedsRefresh,
  toSessionJson,
  type AuthSessionData,
} from "./auth-session";
import {
  assertSessionJsonSafe,
  handleAuthSessionGet,
  handleOAuthCallback,
  redeemBrokerLoginCode,
  type AuthSessionStore,
} from "./auth-handlers";
import { refreshGoTrueSession } from "./gotrue-refresh.server";
import {
  getOrCreateDeviceMemberId,
  readDeviceMemberIdFromCookie,
} from "./device-member-id";

function memoryStore(initial: AuthSessionData | null = null): AuthSessionStore & {
  snapshot: () => AuthSessionData | null;
} {
  let data = initial;
  return {
    read: async () => data,
    write: async (next) => {
      data = next;
    },
    clear: async () => {
      data = null;
    },
    snapshot: () => data,
  };
}

const DEVICE_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("sessionFromBrokerRedeemJson", () => {
  test("reads the broker redeem body", () => {
    const session = sessionFromBrokerRedeemJson(
      {
        access_token: "at",
        refresh_token: "rt",
        expires_at: 1_700_000_000,
        token: "at",
      },
      1_600_000_000,
    );
    expect(session).toEqual({
      accessToken: "at",
      refreshToken: "rt",
      expiresAt: 1_700_000_000,
      issuedAt: 1_600_000_000,
    });
  });

  test("rejects a body without a refresh token", () => {
    expect(sessionFromBrokerRedeemJson({ access_token: "at", expires_at: 1 })).toBeNull();
  });
});

describe("handleOAuthCallback", () => {
  test("redeems the code and redirects clean", async () => {
    const store = memoryStore();
    const request = new Request(
      "https://gymperf-member-web.example/auth/callback?code=one-time-code",
    );
    const response = await handleOAuthCallback(request, store, {
      deviceMemberId: DEVICE_ID,
      redeem: async (loginCode, deviceMemberId) => {
        expect(loginCode).toBe("one-time-code");
        expect(deviceMemberId).toBe(DEVICE_ID);
        return {
          accessToken: "access-1",
          refreshToken: "refresh-1",
          expiresAt: 9999999999,
          issuedAt: 1,
        };
      },
    });

    expect(response.status).toBe(302);
    const location = response.headers.get("Location");
    expect(location).toBe("/");
    assertCleanRedirectLocation(location!);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(store.snapshot()?.accessToken).toBe("access-1");
    expect(store.snapshot()?.refreshToken).toBe("refresh-1");
  });

  test("rejects session tokens in the callback URL", async () => {
    const store = memoryStore();
    const response = await handleOAuthCallback(
      new Request(
        "https://example.com/auth/callback?code=one-time&access_token=at&refresh_token=rt",
      ),
      store,
      {
        deviceMemberId: DEVICE_ID,
        redeem: async () => {
          throw new Error("should not redeem");
        },
      },
    );
    expect(response.status).toBe(400);
    expect(store.snapshot()).toBeNull();
  });

  test("returns 400 when the code or device is missing", async () => {
    const store = memoryStore();
    const response = await handleOAuthCallback(
      new Request("https://example.com/auth/callback?code=one-time"),
      store,
      {
        deviceMemberId: null,
        redeem: async () => {
          throw new Error("should not redeem");
        },
      },
    );
    expect(response.status).toBe(400);
    expect(store.snapshot()).toBeNull();
  });
});

describe("redeemBrokerLoginCode", () => {
  test("posts the code and device id and keeps the refresh token server-side", async () => {
    const session = await redeemBrokerLoginCode({
      loginCode: "one-time-code",
      deviceMemberId: DEVICE_ID,
      brokerUrl: "https://example.supabase.co/functions/v1/token-broker",
      publishableKey: "publishable",
      fetchImpl: async (input, init) => {
        expect(String(input)).toContain("/functions/v1/token-broker");
        expect(JSON.parse(String(init?.body))).toEqual({
          loginCode: "one-time-code",
          deviceMemberId: DEVICE_ID,
        });
        return new Response(
          JSON.stringify({
            access_token: "access-1",
            refresh_token: "refresh-1",
            expires_at: 1_700_000_000,
            token: "access-1",
          }),
          { status: 200 },
        );
      },
    });
    expect(session.accessToken).toBe("access-1");
    expect(session.refreshToken).toBe("refresh-1");
  });
});

describe("handleAuthSessionGet", () => {
  test("no cookie -> 401", async () => {
    const response = await handleAuthSessionGet({
      store: memoryStore(),
      refresh: async () => {
        throw new Error("should not refresh");
      },
    });
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).not.toHaveProperty("refresh_token");
  });

  test("valid unexpired access token -> returns token only", async () => {
    const now = 1_700_000_000;
    const store = memoryStore({
      accessToken: "live-at",
      refreshToken: "secret-rt",
      expiresAt: now + 3600,
      issuedAt: now,
    });
    const response = await handleAuthSessionGet({
      store,
      nowSeconds: now,
      refresh: async () => {
        throw new Error("should not refresh");
      },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ token: "live-at", expiresAt: now + 3600 });
    assertSessionJsonSafe(body);
    expect(JSON.stringify(body)).not.toContain("secret-rt");
    expect(JSON.stringify(body)).not.toContain("refresh");
  });

  test("expired cookie with valid refresh -> rotates refresh_token in cookie, returns new access", async () => {
    const now = 1_700_000_000;
    const store = memoryStore({
      accessToken: "old-at",
      refreshToken: "old-rt",
      expiresAt: now - 10,
      issuedAt: now - 4000,
    });

    const response = await handleAuthSessionGet({
      store,
      nowSeconds: now,
      refresh: async (refreshToken) => {
        expect(refreshToken).toBe("old-rt");
        return {
          accessToken: "new-at",
          refreshToken: "rotated-rt",
          expiresAt: now + 3600,
        };
      },
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ token: "new-at", expiresAt: now + 3600 });
    assertSessionJsonSafe(body);
    expect(JSON.stringify(body)).not.toContain("rotated-rt");
    expect(JSON.stringify(body)).not.toContain("old-rt");

    const cookie = store.snapshot();
    expect(cookie?.accessToken).toBe("new-at");
    expect(cookie?.refreshToken).toBe("rotated-rt");
  });

  test("refresh failure clears cookie and returns 401", async () => {
    const now = 1_700_000_000;
    const store = memoryStore({
      accessToken: "old-at",
      refreshToken: "bad-rt",
      expiresAt: now - 10,
      issuedAt: now - 4000,
    });
    const response = await handleAuthSessionGet({
      store,
      nowSeconds: now,
      refresh: async () => {
        throw new Error("invalid refresh");
      },
    });
    expect(response.status).toBe(401);
    expect(store.snapshot()).toBeNull();
  });
});

describe("toSessionJson / sessionNeedsRefresh", () => {
  test("never exposes refresh_token", () => {
    const json = toSessionJson({
      accessToken: "a",
      refreshToken: "must-not-leak",
      expiresAt: 1,
      issuedAt: 1,
    });
    assertSessionJsonSafe(json);
    expect(JSON.stringify(json)).not.toContain("must-not-leak");
  });

  test("refresh skew matches 60s", () => {
    expect(sessionNeedsRefresh(1000, 939)).toBe(false);
    expect(sessionNeedsRefresh(1000, 940)).toBe(true);
  });
});

describe("deviceMemberId", () => {
  test("reads persisted UUID from cookie", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    expect(readDeviceMemberIdFromCookie(`gp_device_member_id=${id}`)).toBe(id);
    expect(isDeviceMemberId(id)).toBe(true);
  });

  test("generates once and persists via write callback", () => {
    let written = "";
    const first = getOrCreateDeviceMemberId("", (id) => {
      written = id;
    });
    expect(isDeviceMemberId(first)).toBe(true);
    expect(written).toBe(first);
    const second = getOrCreateDeviceMemberId(
      `gp_device_member_id=${first}`,
      () => {
        throw new Error("should not rewrite");
      },
    );
    expect(second).toBe(first);
  });
});

describe("buildBrokerAuthorizeUrl", () => {
  test("includes surface memberWeb and returnUrl", () => {
    const url = buildBrokerAuthorizeUrl({
      brokerBaseUrl: "https://example.supabase.co/functions/v1/token-broker",
      deviceMemberId: "550e8400-e29b-41d4-a716-446655440000",
      returnUrl:
        "https://gymperf-member-web.7r2t2gzhkq.workers.dev/auth/callback",
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get("oauth")).toBe("authorize");
    expect(parsed.searchParams.get("surface")).toBe("memberWeb");
    expect(parsed.searchParams.get("returnUrl")).toBe(
      "https://gymperf-member-web.7r2t2gzhkq.workers.dev/auth/callback",
    );
  });
});

describe("refreshGoTrueSession", () => {
  test("maps GoTrue JSON and requires rotated refresh_token", async () => {
    const result = await refreshGoTrueSession({
      refreshToken: "old",
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "anon",
      nowSeconds: 1000,
      fetchImpl: async (input, init) => {
        expect(String(input)).toContain("grant_type=refresh_token");
        expect(init?.method).toBe("POST");
        const body = JSON.parse(String(init?.body));
        expect(body.refresh_token).toBe("old");
        return new Response(
          JSON.stringify({
            access_token: "new-at",
            refresh_token: "new-rt",
            expires_in: 3600,
          }),
          { status: 200 },
        );
      },
    });
    expect(result).toEqual({
      accessToken: "new-at",
      refreshToken: "new-rt",
      expiresAt: 4600,
    });
  });
});
