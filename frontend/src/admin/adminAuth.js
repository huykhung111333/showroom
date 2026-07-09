const ADMIN_TOKEN_KEY = "showroom_admin_token";
const LEGACY_KEY = "showroom_admin_api_key";

// Auth is now based on an httpOnly session cookie — no token is kept in
// client-side storage. This clears any tokens left by the previous
// localStorage-based flow so they don't linger.
export function clearLegacyAdminTokens() {
  try {
    window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Storage may be unavailable (private mode); nothing to clean up.
  }
}
