/**
 * Injectable OAuth callback + session resolution — unit-tested without h3 ALS.
 * Route files wire these to real sealed-cookie + GoTrue helpers.
 */

import {
  assertCleanRedirectLocation,
  sessionFromBrokerRedeemJson,
  sessionNeedsRefresh,
  toSessionJson,
  type AuthSessionData,
  type GoTrueRefreshedSession,
  type SessionJsonResponse,
} from "./auth-session";

const NO_STORE = { "Cache-Control": "private, no-store" };

export interface AuthSessionStore {
  read(): Promise<AuthSessionData | null>;
  write(data: AuthSessionData): Promise<void>;
  clear(): Promise<void>;
}

export interface LoginCodeRedeemer {
  deviceMemberId: string | null;
  redeem(loginCode: string, deviceMemberId: string): Promise<AuthSessionData>;
}

const UNSAFE_CALLBACK_PARAMS = [
  "access_token",
  "refresh_token",
  "token",
  "expires_at",
];

export async function handleOAuthCallback(
  request: Request,
  store: Pick<AuthSessionStore, "write">,
  redeemer: LoginCodeRedeemer,
): Promise<Response> {
  const url = new URL(request.url);
  if (UNSAFE_CALLBACK_PARAMS.some((key) => url.searchParams.has(key))) {
    return Response.json(
      { error: "OAuth callback must not include session tokens" },
      { status: 400, headers: NO_STORE },
    );
  }

  const loginCode = url.searchParams.get("code")?.trim() ?? "";
  if (!loginCode || !redeemer.deviceMemberId) {
    return Response.json(
      { error: "OAuth callback missing login code or device" },
      { status: 400, headers: NO_STORE },
    );
  }

  let session: AuthSessionData;
  try {
    session = await redeemer.redeem(loginCode, redeemer.deviceMemberId);
  } catch {
    return Response.json(
      { error: "Invalid or expired login code" },
      { status: 401, headers: NO_STORE },
    );
  }

  await store.write(session);

  const location = "/";
  assertCleanRedirectLocation(location);

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function redeemBrokerLoginCode(params: {
  loginCode: string;
  deviceMemberId: string;
  brokerUrl: string;
  publishableKey: string;
  fetchImpl?: typeof fetch;
}): Promise<AuthSessionData> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(params.brokerUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.publishableKey}`,
      apikey: params.publishableKey,
    },
    body: JSON.stringify({
      loginCode: params.loginCode,
      deviceMemberId: params.deviceMemberId,
    }),
  });
  if (!response.ok) {
    throw new Error("Login code redeem failed");
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error("Login code redeem failed");
  }
  const session = sessionFromBrokerRedeemJson(parsed);
  if (!session) throw new Error("Login code redeem failed");
  return session;
}

export async function handleAuthSessionGet(params: {
  store: AuthSessionStore;
  refresh: (refreshToken: string) => Promise<GoTrueRefreshedSession>;
  nowSeconds?: number;
}): Promise<Response> {
  const nowSeconds = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const existing = await params.store.read();
  if (!existing) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  if (!sessionNeedsRefresh(existing.expiresAt, nowSeconds)) {
    return Response.json(toSessionJson(existing), { headers: NO_STORE });
  }

  try {
    const refreshed = await params.refresh(existing.refreshToken);
    const next: AuthSessionData = {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
      issuedAt: nowSeconds,
    };
    await params.store.write(next);
    return Response.json(toSessionJson(next), { headers: NO_STORE });
  } catch (error) {
    await params.store.clear().catch(() => undefined);
    const message =
      error instanceof Error ? error.message : "Session refresh failed";
    return Response.json({ error: message }, { status: 401, headers: NO_STORE });
  }
}

/** Compile-time + runtime check: client JSON never carries refresh_token. */
export function assertSessionJsonSafe(body: SessionJsonResponse): void {
  const keys = Object.keys(body);
  if (keys.includes("refresh_token") || keys.includes("refreshToken")) {
    throw new Error("Session JSON must never include refresh_token");
  }
  if (!("token" in body) || typeof body.token !== "string") {
    throw new Error("Session JSON must include token");
  }
}
