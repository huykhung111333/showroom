const DEFAULT_TRANSACTION_TTL_MS = 10 * 60 * 1000;
const CALLBACK_PATH = "/api/account/auth/google/callback";

export function parseGoogleOAuthConfig(env = process.env) {
  if (env.CUSTOMER_GOOGLE_AUTH_ENABLED !== "true") return { enabled: false };

  const clientId = required(env.GOOGLE_OAUTH_CLIENT_ID, "GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = required(env.GOOGLE_OAUTH_CLIENT_SECRET, "GOOGLE_OAUTH_CLIENT_SECRET");
  const cookieSecret = required(env.GOOGLE_OAUTH_COOKIE_SECRET, "GOOGLE_OAUTH_COOKIE_SECRET");
  if (cookieSecret.length < 32) {
    throw new Error("GOOGLE_OAUTH_COOKIE_SECRET must be at least 32 characters");
  }
  const tombstoneSecret = required(env.GOOGLE_IDENTITY_TOMBSTONE_SECRET, "GOOGLE_IDENTITY_TOMBSTONE_SECRET");
  if (tombstoneSecret.length < 32) {
    throw new Error("GOOGLE_IDENTITY_TOMBSTONE_SECRET must be at least 32 characters");
  }
  const tombstoneKeyVersion = optionalKeyVersion(env.GOOGLE_IDENTITY_TOMBSTONE_KEY_VERSION, "current");
  const previousTombstoneSecret = optionalSecret(env.GOOGLE_IDENTITY_TOMBSTONE_PREVIOUS_SECRET);
  const previousTombstoneKeyVersion = optionalKeyVersion(env.GOOGLE_IDENTITY_TOMBSTONE_PREVIOUS_KEY_VERSION, "previous");
  if (previousTombstoneSecret && previousTombstoneSecret.length < 32) {
    throw new Error("GOOGLE_IDENTITY_TOMBSTONE_PREVIOUS_SECRET must be at least 32 characters");
  }
  if (previousTombstoneSecret && previousTombstoneKeyVersion === tombstoneKeyVersion) {
    throw new Error("GOOGLE identity tombstone key versions must be distinct");
  }

  const redirectUri = parseRedirectUri(required(env.GOOGLE_OAUTH_REDIRECT_URI, "GOOGLE_OAUTH_REDIRECT_URI"));
  const frontendBaseUrl = parseFrontendBaseUrl(required(env.FRONTEND_BASE_URL, "FRONTEND_BASE_URL"));
  return {
    enabled: true,
    clientId,
    clientSecret,
    cookieSecret,
    tombstoneSecret,
    tombstoneKeys: [
      { keyVersion: tombstoneKeyVersion, secret: tombstoneSecret },
      ...(previousTombstoneSecret ? [{ keyVersion: previousTombstoneKeyVersion, secret: previousTombstoneSecret }] : []),
    ],
    redirectUri,
    frontendBaseUrl,
    transactionTtlMs: parsePositiveInteger(
      env.GOOGLE_OAUTH_TRANSACTION_TTL_MS,
      "GOOGLE_OAUTH_TRANSACTION_TTL_MS",
      DEFAULT_TRANSACTION_TTL_MS,
    ),
    public: { enabled: true },
  };
}

function parseFrontendBaseUrl(value) {
  let uri;
  try {
    uri = new URL(value);
  } catch {
    throw new Error("FRONTEND_BASE_URL must be an absolute URL");
  }
  const isLocalHttp = uri.protocol === "http:" && ["localhost", "127.0.0.1"].includes(uri.hostname);
  if (!(uri.protocol === "https:" || isLocalHttp) || uri.username || uri.password || uri.search || uri.hash) {
    throw new Error("FRONTEND_BASE_URL must be an HTTPS (or localhost HTTP) origin");
  }
  return uri.toString().replace(/\/$/, "");
}

function required(value, name) {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new Error(`${name} is required when CUSTOMER_GOOGLE_AUTH_ENABLED=true`);
  return normalized;
}

function optionalSecret(value) {
  const normalized = String(value ?? "").trim();
  return normalized || null;
}

function optionalKeyVersion(value, fallback) {
  const normalized = String(value ?? fallback).trim();
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(normalized)) {
    throw new Error("Google identity tombstone key version must be 1..64 safe characters");
  }
  return normalized;
}

function parseRedirectUri(value) {
  let uri;
  try {
    uri = new URL(value);
  } catch {
    throw new Error("GOOGLE_OAUTH_REDIRECT_URI must be an absolute URL");
  }
  const isLocalHttp = uri.protocol === "http:" && ["localhost", "127.0.0.1"].includes(uri.hostname);
  if (!(uri.protocol === "https:" || isLocalHttp) || uri.pathname !== CALLBACK_PATH || uri.search || uri.hash) {
    throw new Error(`GOOGLE_OAUTH_REDIRECT_URI must use HTTPS (or localhost HTTP) and end with ${CALLBACK_PATH}`);
  }
  return uri.toString();
}

function parsePositiveInteger(value, name, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 60_000 || parsed > 60 * 60 * 1000) {
    throw new Error(`${name} must be an integer from 60000 to 3600000`);
  }
  return parsed;
}
