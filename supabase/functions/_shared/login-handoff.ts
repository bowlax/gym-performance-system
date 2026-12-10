/**
 * One-time login handoff. The browser or app redirect carries a random code.
 * The session tokens stay here, sealed, until that code is redeemed once.
 */

export const LOGIN_HANDOFF_TTL_SECONDS = 2 * 60;
const LOGIN_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface LoginHandoffSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  deviceMemberId: string;
}

export function isLoginCode(value: string): boolean {
  return LOGIN_CODE_PATTERN.test(value);
}

export function generateLoginCode(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function appendLoginCodeToReturnUrl(
  returnUrl: string,
  code: string,
): string {
  const url = new URL(returnUrl);
  url.searchParams.set("code", code);
  return url.toString();
}

/**
 * Where the OAuth callback sends the client.
 *
 * Every surface gets a one-time `code`. TEMPORARY for `ios`: the released app
 * (1.0.3) reads the session straight from the URL, so it gets those params as
 * well. Remove the `ios` branch once a build that redeems the code is the one
 * members have. The member site rejects tokens in its callback, so it must
 * never get them.
 */
export function callbackRedirectUrl(
  surface: string,
  returnUrl: string,
  code: string,
  session: { accessToken: string; refreshToken: string; expiresAt: number },
): string {
  const url = new URL(appendLoginCodeToReturnUrl(returnUrl, code));
  if (surface === "ios") {
    url.searchParams.set("access_token", session.accessToken);
    url.searchParams.set("refresh_token", session.refreshToken);
    url.searchParams.set("expires_at", String(session.expiresAt));
    url.searchParams.set("token", session.accessToken);
  }
  return url.toString();
}

export async function loginCodeHash(code: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function sealLoginHandoff(
  session: LoginHandoffSession,
  secret: string,
): Promise<string> {
  const key = await importSealKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(session));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: copyBytes(iv) },
      key,
      copyBytes(plaintext),
    ),
  );
  const packed = new Uint8Array(iv.length + ciphertext.length);
  packed.set(iv, 0);
  packed.set(ciphertext, iv.length);
  return bytesToBase64(packed);
}

export async function openLoginHandoff(
  sealed: string,
  secret: string,
): Promise<LoginHandoffSession> {
  const packed = base64ToBytes(sealed);
  if (packed.length < 13) {
    throw new Error("Invalid login handoff");
  }
  const key = await importSealKey(secret);
  const iv = packed.subarray(0, 12);
  const ciphertext = packed.subarray(12);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: copyBytes(iv) },
    key,
    copyBytes(ciphertext),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as Partial<
    LoginHandoffSession
  >;
  if (!isLoginHandoffSession(parsed)) {
    throw new Error("Invalid login handoff");
  }
  return parsed;
}

function isLoginHandoffSession(
  value: Partial<LoginHandoffSession>,
): value is LoginHandoffSession {
  return typeof value.accessToken === "string" &&
    value.accessToken.length > 0 &&
    typeof value.refreshToken === "string" &&
    value.refreshToken.length > 0 &&
    typeof value.expiresAt === "number" &&
    Number.isFinite(value.expiresAt) &&
    typeof value.deviceMemberId === "string" &&
    value.deviceMemberId.length > 0;
}

async function importSealKey(secret: string): Promise<CryptoKey> {
  if (secret.trim().length < 32) {
    throw new Error("OAUTH_STATE_SECRET must be at least 32 characters");
  }
  const material = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey(
    "raw",
    copyBytes(new Uint8Array(material)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replaceAll("+", "-").replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
