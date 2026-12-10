import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  appendLoginCodeToReturnUrl,
  callbackRedirectUrl,
  generateLoginCode,
  isLoginCode,
  openLoginHandoff,
  sealLoginHandoff,
} from "./login-handoff.ts";

const SECRET = "oauth-state-secret-at-least-32-characters";

Deno.test("login code is 43 url-safe chars and not a session token", () => {
  const code = generateLoginCode();
  assert(isLoginCode(code));
  assertEquals(code.includes("."), false);
});

Deno.test("return URL carries only the login code", () => {
  const code = "a".repeat(43);
  const url = new URL(
    appendLoginCodeToReturnUrl("https://app.example/auth/callback", code),
  );
  assertEquals(url.searchParams.get("code"), code);
  assertEquals(url.searchParams.get("access_token"), null);
  assertEquals(url.searchParams.get("refresh_token"), null);
  assertEquals(url.searchParams.get("token"), null);
  assertEquals(url.searchParams.get("expires_at"), null);
});

Deno.test("sealed handoff hides the refresh token", async () => {
  const session = {
    accessToken: "access-token-value",
    refreshToken: "refresh-token-value",
    expiresAt: 1_700_000_000,
    deviceMemberId: "aaaaaaaa-0000-0000-0000-000000000001",
  };
  const sealed = await sealLoginHandoff(session, SECRET);
  assertEquals(sealed.includes(session.refreshToken), false);
  assertEquals(sealed.includes(session.accessToken), false);
  assertEquals(await openLoginHandoff(sealed, SECRET), session);
  await assertRejects(() => openLoginHandoff(sealed, `${SECRET}-other`));
});

Deno.test("ios callback carries the code and, for the released app, the session", () => {
  const url = new URL(
    callbackRedirectUrl("ios", "gymperformance://connect", "the-code", {
      accessToken: "aaa.bbb.ccc",
      refreshToken: "refresh",
      expiresAt: 1735689600,
    }),
  );
  const params = Object.fromEntries(url.searchParams);
  const expected = {
    code: "the-code",
    access_token: "aaa.bbb.ccc",
    refresh_token: "refresh",
    expires_at: "1735689600",
    token: "aaa.bbb.ccc",
  };
  if (JSON.stringify(params) !== JSON.stringify(expected)) {
    throw new Error(`unexpected params: ${url.search}`);
  }
});

Deno.test("member web callback carries the code only", () => {
  const url = new URL(
    callbackRedirectUrl("memberWeb", "https://app.example/auth/callback", "the-code", {
      accessToken: "aaa.bbb.ccc",
      refreshToken: "refresh",
      expiresAt: 1735689600,
    }),
  );
  if (url.search !== "?code=the-code") throw new Error(`unexpected: ${url.search}`);
});
