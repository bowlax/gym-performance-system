/**
 * Token Broker — Supabase Edge Function
 *
 * Exchanges a TeamUp access token (plus device member UUID and surface) for a
 * Supabase session JWT carrying member_id, gym_id, and app_role claims for RLS.
 *
 * Paths:
 *   - OAuth unconfigured (local/dev): POST → hand-minted HS256 `{ token }`.
 *   - OAuth configured + any POST body (stub or a client-supplied bearer):
 *     rejected (403). Production sessions are minted only on the OAuth callback,
 *     after the broker exchanges the authorization code with TeamUp.
 *   - OAuth callback: stores a one-time login code and redirects to the
 *     allowlisted return URL with `?code=` (`ios` also gets the session
 *     params for now, see callbackRedirectUrl). The client redeems that code
 *     with POST `{ loginCode, deviceMemberId }` for the Auth session
 *     (`access_token`, `refresh_token`, `expires_at`, `token`).
 *     Requires Custom Access Token Hook so app_metadata is promoted to
 *     top-level claims. With no allowlisted return URL the callback returns
 *     that session JSON directly.
 *
 * When TeamUp OAuth env vars are set, also exposes GET authorize/callback
 * routes for backend-driven OAuth (authorization code + PKCE). Without those
 * vars, only the POST stub path is available.
 *
 * Required environment variables (set via `supabase secrets set` or `.env` for local serve):
 *   SUPABASE_URL        — project API URL (provided automatically on hosted runtime)
 *   SERVICE_ROLE_KEY    — service role secret key (bypasses RLS for member create/adopt)
 *   JWT_SIGNING_SECRET  — HS256 session mint only when OAuth is unconfigured (local/dev).
 *                         Not used on the real OAuth / Auth-session path.
 *   OAUTH_STATE_SECRET  — HMAC for OAuth `state` (authorize/callback). Required when
 *                         TeamUp OAuth is configured. Must NOT be the project JWT secret.
 *
 * Optional TeamUp OAuth (all required together to enable the real OAuth path):
 *   TEAMUP_OAUTH_CLIENT_ID
 *   TEAMUP_OAUTH_CLIENT_SECRET
 *   TEAMUP_OAUTH_REDIRECT_URI
 *   TEAMUP_OAUTH_PROVIDER_ID
 *   TEAMUP_OAUTH_ALLOWED_RETURN_URLS_IOS / _MEMBER_WEB
 *                         — comma-separated exact-match allowlists for the client
 *                         `returnUrl` query param (per `surface`). Non-allowlisted
 *                         returnUrl is ignored (callback returns JSON).
 *                         Surfaces are `ios` and `memberWeb` only. The broker
 *                         always issues `app_role: member`.
 *   TEAMUP_OAUTH_SCOPE (optional; default read_write provider:<PROVIDER_ID>)
 *   TEAMUP_OAUTH_AUTHORIZE_URL / TEAMUP_OAUTH_TOKEN_URL (optional overrides)
 *
 * Note: custom secrets must not use the SUPABASE_ prefix — the hosted runtime
 * reserves that prefix and rejects custom secrets named with it.
 *
 * Local development:
 *   npm install
 *   supabase start
 *   supabase functions serve token-broker --no-verify-jwt --env-file supabase/.env.local
 *
 * Deploy (manual):
 *   supabase link --project-ref <PROJECT_REF>
 *   supabase secrets set --env-file supabase/.env.production
 *   supabase functions deploy token-broker --no-verify-jwt
 */

import { createClient, type SupabaseClient, type User } from "jsr:@supabase/supabase-js@2";
import { SignJWT } from "jsr:@panva/jose@6";
import {
  buildTeamUpAuthorizeUrl,
  decodeTeamUpAccessToken,
  exchangeTeamUpAuthorizationCode,
  generatePkceCodeVerifier,
  isTeamUpOAuthConfigured,
  parseOAuthCallbackParams,
  pkceCodeChallengeS256,
  readTeamUpOAuthConfig,
  resolveOAuthGetRoute,
  resolveOAuthReturnUrl,
  shouldUseStubTeamUpPath,
  signOAuthState,
  stubTeamUpVerification,
  verifyOAuthState,
  type TeamUpVerificationResult,
} from "../_shared/teamup-oauth.ts";
import {
  callbackRedirectUrl,
  generateLoginCode,
  isLoginCode,
  LOGIN_HANDOFF_TTL_SECONDS,
  loginCodeHash,
  openLoginHandoff,
  sealLoginHandoff,
} from "../_shared/login-handoff.ts";
import {
  customerDisplayName,
  customerRosterId,
  lookupCustomerRecordByEmailBestEffort,
} from "../_shared/teamup-customers.ts";

// Minimal schema types for compile-time checking without a generated Database type.
interface GymRow {
  id: string;
}

interface MemberRow {
  id: string;
  auth_user_id: string | null;
}

type ServiceClient = SupabaseClient;

/** Issued session: Auth path returns the full pair; stub returns token only. */
type IssuedSession =
  | {
    kind: "hs256";
    token: string;
  }
  | {
    kind: "auth";
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  };

const AUTH_EMAIL_DOMAIN = "auth.gymperf.local";

export function syntheticAuthEmail(teamupCustomerId: string): string {
  const local = teamupCustomerId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `teamup-${local}@${AUTH_EMAIL_DOMAIN}`;
}

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type Surface = "ios" | "memberWeb";
type AppRole = "member";

interface TokenBrokerRequest {
  teamupToken: string;
  deviceMemberId: string;
  surface: Surface;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SURFACES: readonly Surface[] = ["ios", "memberWeb"];

const JWT_LIFETIME_SECONDS = 60 * 60;

interface PostgrestErrorLike {
  message?: string;
  name?: string;
  stack?: string;
  details?: string;
  hint?: string;
  code?: string;
}

function logSupabaseError(
  context: string,
  error: PostgrestErrorLike,
): void {
  console.error(`token-broker supabase ${context} error message:`, error.message);
  if (error.details) {
    console.error(`token-broker supabase ${context} error details:`, error.details);
  }
  if (error.hint) {
    console.error(`token-broker supabase ${context} error hint:`, error.hint);
  }
  if (error.code) {
    console.error(`token-broker supabase ${context} error code:`, error.code);
  }
}

function logCaughtError(error: unknown): void {
  console.error("token-broker failed");

  if (error instanceof Error) {
    console.error("token-broker error name:", error.name);
    console.error("token-broker error message:", error.message);
    if (error.stack) {
      console.error("token-broker error stack:", error.stack);
    }
    return;
  }

  if (typeof error === "object" && error !== null) {
    const record = error as PostgrestErrorLike;
    if (record.message) {
      console.error("token-broker error message:", record.message);
    }
    if (record.name) {
      console.error("token-broker error name:", record.name);
    }
    if (record.stack) {
      console.error("token-broker error stack:", record.stack);
    }
    if (record.details) {
      console.error("token-broker supabase error details:", record.details);
    }
    if (record.hint) {
      console.error("token-broker supabase error hint:", record.hint);
    }
    if (record.code) {
      console.error("token-broker supabase error code:", record.code);
    }
    if (!record.message && !record.name && !record.details && !record.code) {
      try {
        console.error("token-broker error value:", JSON.stringify(error));
      } catch {
        console.error("token-broker error value:", String(error));
      }
    }
    return;
  }

  console.error("token-broker error value:", String(error));
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function redirectResponse(location: string, status = 302): Response {
  return new Response(null, {
    status,
    headers: { ...corsHeaders, Location: location },
  });
}

function isSurface(value: string): value is Surface {
  return (SURFACES as readonly string[]).includes(value);
}

function parseRequestBody(body: unknown): TokenBrokerRequest | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const teamupToken = record.teamupToken;
  const deviceMemberId = record.deviceMemberId;
  const surface = record.surface;

  if (typeof teamupToken !== "string" || teamupToken.length === 0) {
    return null;
  }

  if (
    typeof deviceMemberId !== "string" ||
    !UUID_PATTERN.test(deviceMemberId)
  ) {
    return null;
  }

  if (typeof surface !== "string" || !isSurface(surface)) {
    return null;
  }

  return { teamupToken, deviceMemberId, surface };
}

function parseOAuthAuthorizeParams(
  url: URL,
): { deviceMemberId: string; surface: Surface; returnUrl: string | null } | null {
  const deviceMemberId = url.searchParams.get("deviceMemberId");
  const surface = url.searchParams.get("surface");
  const returnUrl = url.searchParams.get("returnUrl");

  if (!deviceMemberId || !UUID_PATTERN.test(deviceMemberId)) {
    return null;
  }
  if (!surface || !isSurface(surface)) {
    return null;
  }

  return {
    deviceMemberId,
    surface,
    returnUrl: returnUrl && returnUrl.length > 0 ? returnUrl : null,
  };
}

async function verifyTeamUpToken(
  token: string,
): Promise<TeamUpVerificationResult> {
  // Client-supplied bearers are never decoded. Production identity comes from
  // the OAuth callback, which exchanges the code with TeamUp and then decodes
  // the token TeamUp returned.
  if (!shouldUseStubTeamUpPath(token)) {
    throw new Error(
      "Client-supplied TeamUp tokens are not accepted when TeamUp OAuth is configured",
    );
  }

  const config = readTeamUpOAuthConfig();
  return stubTeamUpVerification(config?.providerId);
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function createServiceClient(): ServiceClient {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const serviceRoleKey = requireEnv("SERVICE_ROLE_KEY");

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function lookupGymId(
  supabase: ServiceClient,
  providerId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("gyms")
    .select("id")
    .eq("teamup_provider_id", providerId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    logSupabaseError("lookupGymId", error);
    throw error;
  }

  const gym = data as GymRow | null;
  return gym?.id ?? null;
}

async function createOrAdoptMember(
  supabase: ServiceClient,
  gymId: string,
  teamupCustomerId: string,
  deviceMemberId: string,
  displayName: string | null,
  teamupEmail: string | null,
  teamupRosterId: string | null,
): Promise<MemberRow> {
  const { data: existing, error: lookupError } = await supabase
    .from("members")
    .select("id, auth_user_id")
    .eq("gym_id", gymId)
    .eq("teamup_customer_id", teamupCustomerId)
    .is("deleted_at", null)
    .maybeSingle();

  if (lookupError) {
    logSupabaseError("createOrAdoptMember.lookup", lookupError);
    throw lookupError;
  }

  const existingMember = existing as MemberRow | null;
  if (existingMember?.id) {
    const patch: Record<string, unknown> = {};
    if (displayName) patch.display_name = displayName;
    if (teamupEmail) patch.teamup_email = teamupEmail;
    if (teamupRosterId) patch.teamup_roster_id = teamupRosterId;
    if (Object.keys(patch).length > 0) {
      const { error: updateError } = await supabase
        .from("members")
        .update(patch)
        .eq("id", existingMember.id)
        .eq("gym_id", gymId);
      if (updateError) {
        logSupabaseError("createOrAdoptMember.updateIdentity", updateError);
        throw updateError;
      }
    }
    return {
      id: existingMember.id,
      auth_user_id: existingMember.auth_user_id ?? null,
    };
  }

  const insertRow: Record<string, unknown> = {
    id: deviceMemberId,
    gym_id: gymId,
    teamup_customer_id: teamupCustomerId,
  };
  if (displayName) insertRow.display_name = displayName;
  if (teamupEmail) insertRow.teamup_email = teamupEmail;
  if (teamupRosterId) insertRow.teamup_roster_id = teamupRosterId;

  const { data: created, error: insertError } = await supabase
    .from("members")
    .insert(insertRow)
    .select("id, auth_user_id")
    .single();

  if (insertError) {
    logSupabaseError("createOrAdoptMember.insert", insertError);
    throw insertError;
  }

  const createdMember = created as MemberRow;
  return {
    id: createdMember.id,
    auth_user_id: createdMember.auth_user_id ?? null,
  };
}

function appMetadataForMember(
  memberId: string,
  gymId: string,
  appRole: AppRole,
): Record<string, string> {
  return {
    member_id: memberId,
    gym_id: gymId,
    app_role: appRole,
  };
}

function metadataNeedsUpdate(
  user: User,
  expected: Record<string, string>,
): boolean {
  const meta = (user.app_metadata ?? {}) as Record<string, unknown>;
  return (
    meta.member_id !== expected.member_id ||
    meta.gym_id !== expected.gym_id ||
    meta.app_role !== expected.app_role
  );
}

function isUniqueViolation(error: { message?: string; code?: string }): boolean {
  const message = (error.message ?? "").toLowerCase();
  return (
    error.code === "23505" ||
    message.includes("already been registered") ||
    message.includes("already exists") ||
    message.includes("duplicate") ||
    message.includes("unique")
  );
}

async function findAuthUserByEmail(
  supabase: ServiceClient,
  email: string,
): Promise<User | null> {
  // generateLink returns the existing user when the email is already registered,
  // avoiding a full listUsers scan.
  const { data, error } = await supabase.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (error) {
    logSupabaseError("findAuthUserByEmail.generateLink", error);
    throw error;
  }
  return data.user ?? null;
}

async function linkAuthUserId(
  supabase: ServiceClient,
  memberId: string,
  authUserId: string,
): Promise<void> {
  const { error } = await supabase
    .from("members")
    .update({ auth_user_id: authUserId })
    .eq("id", memberId)
    .is("auth_user_id", null);

  if (error) {
    if (isUniqueViolation(error)) {
      // Another connect won the race; re-read will adopt.
      return;
    }
    logSupabaseError("linkAuthUserId", error);
    throw error;
  }
}

async function createOrFindAuthUser(
  supabase: ServiceClient,
  member: MemberRow,
  teamupCustomerId: string,
  gymId: string,
  appRole: AppRole,
): Promise<User> {
  const email = syntheticAuthEmail(teamupCustomerId);
  const expectedMeta = appMetadataForMember(member.id, gymId, appRole);

  let user: User | null = null;

  if (member.auth_user_id) {
    const { data, error } = await supabase.auth.admin.getUserById(
      member.auth_user_id,
    );
    if (error) {
      logSupabaseError("createOrFindAuthUser.getUserById", error);
      throw error;
    }
    user = data.user;
  }

  if (!user) {
    const created = await supabase.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: expectedMeta,
    });

    if (created.error) {
      if (!isUniqueViolation(created.error)) {
        logSupabaseError("createOrFindAuthUser.createUser", created.error);
        throw created.error;
      }
      user = await findAuthUserByEmail(supabase, email);
      if (!user) {
        throw new Error(
          `Auth user email conflict for ${email} but user could not be loaded`,
        );
      }
    } else {
      user = created.data.user;
    }

    if (!user) {
      throw new Error("createUser returned no user");
    }

    await linkAuthUserId(supabase, member.id, user.id);

    // Re-read in case a concurrent connect linked a different auth user.
    const { data: refreshed, error: refreshError } = await supabase
      .from("members")
      .select("id, auth_user_id")
      .eq("id", member.id)
      .single();
    if (refreshError) {
      logSupabaseError("createOrFindAuthUser.rereadMember", refreshError);
      throw refreshError;
    }
    const linkedId = (refreshed as MemberRow).auth_user_id;
    if (linkedId && linkedId !== user.id) {
      const { data, error } = await supabase.auth.admin.getUserById(linkedId);
      if (error) {
        logSupabaseError("createOrFindAuthUser.getLinkedUser", error);
        throw error;
      }
      user = data.user;
    } else if (!linkedId) {
      // Update lost the race with a non-null write; force-set if still null.
      const { error: forceError } = await supabase
        .from("members")
        .update({ auth_user_id: user.id })
        .eq("id", member.id);
      if (forceError && !isUniqueViolation(forceError)) {
        logSupabaseError("createOrFindAuthUser.forceLink", forceError);
        throw forceError;
      }
    }
  }

  if (!user) {
    throw new Error("Auth user resolve failed");
  }

  if (metadataNeedsUpdate(user, expectedMeta)) {
    const { data, error } = await supabase.auth.admin.updateUserById(user.id, {
      app_metadata: expectedMeta,
    });
    if (error) {
      logSupabaseError("createOrFindAuthUser.updateMetadata", error);
      throw error;
    }
    user = data.user;
  }

  if (!user) {
    throw new Error("Auth user missing after metadata update");
  }

  return user;
}

function createAnonClient(): ServiceClient {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  // Hosted Edge runtime injects SUPABASE_ANON_KEY; local serve may use the
  // publishable key under the same name or GYMPERF-style env — prefer standard.
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("GYMPERF_SUPABASE_PUBLISHABLE_KEY");
  if (!anonKey) {
    throw new Error(
      "Missing SUPABASE_ANON_KEY (required to verifyOtp for Auth-session issuance)",
    );
  }
  return createClient(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function establishAuthSession(
  service: ServiceClient,
  email: string,
): Promise<{ accessToken: string; refreshToken: string; expiresAt: number }> {
  const link = await service.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (link.error) {
    logSupabaseError("establishAuthSession.generateLink", link.error);
    throw link.error;
  }

  const tokenHash = link.data.properties?.hashed_token;
  if (!tokenHash) {
    throw new Error("generateLink did not return hashed_token");
  }

  const anon = createAnonClient();
  const verified = await anon.auth.verifyOtp({
    type: "email",
    token_hash: tokenHash,
  });
  if (verified.error) {
    logSupabaseError("establishAuthSession.verifyOtp", verified.error);
    throw verified.error;
  }

  const session = verified.data.session;
  if (!session?.access_token || !session.refresh_token) {
    throw new Error("verifyOtp returned no session tokens");
  }

  const expiresAt = session.expires_at ??
    Math.floor(Date.now() / 1000) + (session.expires_in ?? JWT_LIFETIME_SECONDS);

  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt,
  };
}

async function mintSupabaseJwt(
  memberId: string,
  gymId: string,
  appRole: AppRole,
): Promise<string> {
  const jwtSecret = requireEnv("JWT_SIGNING_SECRET");
  const now = Math.floor(Date.now() / 1000);

  // PostgREST maps JWT "role" to a Postgres role (authenticated/anon/service_role).
  // App roles (member/coach/owner) live in app_role for RLS policy checks.
  return await new SignJWT({
    sub: memberId,
    role: "authenticated",
    app_role: appRole,
    member_id: memberId,
    gym_id: gymId,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("supabase")
    .setAudience("authenticated")
    .setIssuedAt(now)
    .setExpirationTime(now + JWT_LIFETIME_SECONDS)
    .sign(new TextEncoder().encode(jwtSecret));
}

async function issueMemberSession(
  verification: TeamUpVerificationResult,
  deviceMemberId: string,
  _surface: Surface,
  useAuthSession: boolean,
): Promise<IssuedSession | { error: string; status: number }> {
  // ios and memberWeb are the only surfaces. Both are members. The owner
  // session is provisioned on the owner API and does not come through here.
  const role: AppRole = "member";

  const supabase = createServiceClient();
  const gymId = await lookupGymId(supabase, verification.providerId);

  if (!gymId) {
    return { error: "Gym not found for TeamUp provider", status: 404 };
  }

  let displayName = verification.displayName;
  let teamupRosterId: string | null = null;
  if (verification.teamupEmail) {
    const record = await lookupCustomerRecordByEmailBestEffort(
      verification.teamupEmail,
    );
    if (record) {
      const rosterName = customerDisplayName(record);
      if (rosterName) displayName = rosterName;
      teamupRosterId = customerRosterId(record);
    }
  }

  const member = await createOrAdoptMember(
    supabase,
    gymId,
    verification.teamupCustomerId,
    deviceMemberId,
    displayName,
    verification.teamupEmail,
    teamupRosterId,
  );

  // Stub / OAuth-unconfigured: hand-mint HS256 (local/dev only).
  // Production callbacks pass useAuthSession and establish an Auth session.
  if (!useAuthSession) {
    const token = await mintSupabaseJwt(member.id, gymId, role);
    return { kind: "hs256", token };
  }

  const user = await createOrFindAuthUser(
    supabase,
    member,
    verification.teamupCustomerId,
    gymId,
    role,
  );

  const session = await establishAuthSession(
    supabase,
    user.email ?? syntheticAuthEmail(verification.teamupCustomerId),
  );

  return {
    kind: "auth",
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  };
}

function sessionJsonResponse(session: IssuedSession): Response {
  if (session.kind === "hs256") {
    return jsonResponse({ token: session.token }, 200);
  }
  return jsonResponse(
    {
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
      expires_at: session.expiresAt,
      token: session.accessToken,
    },
    200,
  );
}

async function handlePost(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if (isLoginRedeemBody(body)) {
    return await handleLoginRedeem(body);
  }

  const request = parseRequestBody(body);
  if (!request) {
    return jsonResponse(
      {
        error:
          "Invalid request body. Expected teamupToken (string), deviceMemberId (UUID), surface (ios | memberWeb).",
      },
      400,
    );
  }

  // Production (OAuth configured): no client-supplied bearer is exchanged for
  // a session. Local/dev (OAuth unconfigured): stub POST still mints HS256.
  if (isTeamUpOAuthConfigured()) {
    return jsonResponse(
      {
        error:
          "Client-supplied TeamUp tokens are not accepted when TeamUp OAuth is configured. Use the OAuth authorize flow.",
      },
      403,
    );
  }

  const verification = await verifyTeamUpToken(request.teamupToken);
  // Reached only when OAuth is unconfigured: local HS256 stub, never an Auth session.
  const result = await issueMemberSession(
    verification,
    request.deviceMemberId,
    request.surface,
    false,
  );

  if ("error" in result) {
    return jsonResponse({ error: result.error }, result.status);
  }

  return sessionJsonResponse(result);
}

function isLoginRedeemBody(body: unknown): boolean {
  return typeof body === "object" && body !== null && "loginCode" in body;
}

function parseLoginRedeemBody(
  body: unknown,
): { loginCode: string; deviceMemberId: string } | null {
  if (!isLoginRedeemBody(body)) return null;
  const record = body as Record<string, unknown>;
  const loginCode = record.loginCode;
  const deviceMemberId = record.deviceMemberId;
  if (typeof loginCode !== "string" || loginCode.length === 0) return null;
  if (typeof deviceMemberId !== "string" || !UUID_PATTERN.test(deviceMemberId)) {
    return null;
  }
  return { loginCode, deviceMemberId };
}

async function handleLoginRedeem(body: unknown): Promise<Response> {
  const request = parseLoginRedeemBody(body);
  if (!request) {
    return jsonResponse(
      {
        error:
          "Invalid request body. Expected loginCode and deviceMemberId (UUID).",
      },
      400,
    );
  }
  if (!isLoginCode(request.loginCode)) {
    return jsonResponse({ error: "Invalid or expired login code" }, 401);
  }

  const supabase = createServiceClient();
  const codeHash = await loginCodeHash(request.loginCode);
  const now = new Date().toISOString();
  const deleted = await supabase
    .from("broker_login_handoffs")
    .delete()
    .eq("code_hash", codeHash)
    .gt("expires_at", now)
    .select("sealed_payload")
    .maybeSingle();
  if (deleted.error || !deleted.data?.sealed_payload) {
    return jsonResponse({ error: "Invalid or expired login code" }, 401);
  }

  let handoff;
  try {
    handoff = await openLoginHandoff(
      deleted.data.sealed_payload,
      requireEnv("OAUTH_STATE_SECRET"),
    );
  } catch {
    return jsonResponse({ error: "Invalid or expired login code" }, 401);
  }
  if (
    handoff.deviceMemberId.toLowerCase() !== request.deviceMemberId.toLowerCase()
  ) {
    return jsonResponse({ error: "Invalid or expired login code" }, 401);
  }

  return jsonResponse(
    {
      access_token: handoff.accessToken,
      refresh_token: handoff.refreshToken,
      expires_at: handoff.expiresAt,
      token: handoff.accessToken,
    },
    200,
  );
}

async function storeLoginHandoff(
  session: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  },
  deviceMemberId: string,
): Promise<string> {
  const code = generateLoginCode();
  const secret = requireEnv("OAUTH_STATE_SECRET");
  const sealed = await sealLoginHandoff(
    {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
      deviceMemberId,
    },
    secret,
  );
  const supabase = createServiceClient();
  const expiresAt = new Date(Date.now() + LOGIN_HANDOFF_TTL_SECONDS * 1000)
    .toISOString();
  await supabase
    .from("broker_login_handoffs")
    .delete()
    .lt("expires_at", new Date().toISOString());
  const inserted = await supabase.from("broker_login_handoffs").insert({
    code_hash: await loginCodeHash(code),
    sealed_payload: sealed,
    expires_at: expiresAt,
  });
  if (inserted.error) {
    console.error(
      "token-broker handoff insert:",
      inserted.error.code,
      inserted.error.message,
    );
    throw inserted.error;
  }
  return code;
}

async function handleOAuthAuthorize(req: Request): Promise<Response> {
  const config = readTeamUpOAuthConfig();
  if (!config) {
    return jsonResponse({ error: "TeamUp OAuth is not configured" }, 404);
  }

  const params = parseOAuthAuthorizeParams(new URL(req.url));
  if (!params) {
    return jsonResponse(
      {
        error:
          "Invalid authorize request. Expected deviceMemberId (UUID), surface (ios | memberWeb), optional returnUrl.",
      },
      400,
    );
  }

  const codeVerifier = generatePkceCodeVerifier();
  const codeChallenge = await pkceCodeChallengeS256(codeVerifier);
  // Dedicated secret — must not be the deprecating project JWT secret.
  const stateSecret = requireEnv("OAUTH_STATE_SECRET");
  const returnUrl = resolveOAuthReturnUrl(
    params.surface,
    params.returnUrl,
  );

  const state = await signOAuthState(
    {
      deviceMemberId: params.deviceMemberId,
      surface: params.surface,
      codeVerifier,
      returnUrl,
    },
    stateSecret,
  );

  const authorizeUrl = buildTeamUpAuthorizeUrl(config, {
    codeChallenge,
    state,
  });

  return redirectResponse(authorizeUrl);
}

async function handleOAuthCallback(req: Request): Promise<Response> {
  const config = readTeamUpOAuthConfig();
  if (!config) {
    return jsonResponse({ error: "TeamUp OAuth is not configured" }, 404);
  }

  const url = new URL(req.url);
  const {
    code,
    state: stateToken,
    error: oauthError,
    errorDescription,
  } = parseOAuthCallbackParams(url);
  if (oauthError) {
    const description = errorDescription ??
      "TeamUp authorization was denied";
    return jsonResponse({ error: description }, 400);
  }

  if (!code || !stateToken) {
    return jsonResponse(
      { error: "OAuth callback is missing code or state" },
      400,
    );
  }

  const stateSecret = requireEnv("OAUTH_STATE_SECRET");
  let state;
  try {
    state = await verifyOAuthState(stateToken, stateSecret);
  } catch {
    return jsonResponse({ error: "Invalid or expired OAuth state" }, 400);
  }

  if (!isSurface(state.surface)) {
    return jsonResponse({ error: "Invalid or expired OAuth state" }, 400);
  }

  const teamUpAccessToken = await exchangeTeamUpAuthorizationCode(config, {
    code,
    codeVerifier: state.codeVerifier,
  });

  const verification = decodeTeamUpAccessToken(teamUpAccessToken);
  // OAuth callback always uses the Auth-session path (requires OAuth config).
  const result = await issueMemberSession(
    verification,
    state.deviceMemberId,
    state.surface,
    true,
  );

  if ("error" in result) {
    return jsonResponse({ error: result.error }, result.status);
  }

  const returnUrl = resolveOAuthReturnUrl(
    state.surface,
    state.returnUrl,
  );
  if (returnUrl) {
    if (result.kind !== "auth") {
      return jsonResponse({ error: "Internal server error" }, 500);
    }
    const code = await storeLoginHandoff(
      {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresAt: result.expiresAt,
      },
      state.deviceMemberId,
    );
    return new Response(null, {
      status: 302,
      headers: {
        ...corsHeaders,
        Location: callbackRedirectUrl(state.surface, returnUrl, code, {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          expiresAt: result.expiresAt,
        }),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  return sessionJsonResponse(result);
}

function routeOAuthGet(req: Request): Response | Promise<Response> {
  const route = resolveOAuthGetRoute(new URL(req.url));

  if (route === "authorize") {
    return handleOAuthAuthorize(req);
  }
  if (route === "callback") {
    return handleOAuthCallback(req);
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
}

/**
 * Top-level HTTP router for the token broker.
 * Exported so Deno tests can POST through the real path without Deno.serve.
 */
export async function handleBrokerRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method === "GET") {
      return await routeOAuthGet(req);
    }

    if (req.method === "POST") {
      return await handlePost(req);
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (error) {
    logCaughtError(error);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
}

/** Exported for HTTP-level unit tests that assert status/body without Deno.serve. */
export { handlePost };
