const ADMIN_TOKEN_KEY = "showroom_admin_token";
const LEGACY_KEY = "showroom_admin_api_key";
const LEGACY_SESSION_HINT_KEY = "showroom.adminSession";

// Auth is now based on an httpOnly session cookie — no token is kept in
// client-side storage. This clears tokens and the old session hint left by the
// previous localStorage-based flow so they don't linger.
export function clearLegacyAdminTokens() {
  try {
    window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_KEY);
    window.localStorage.removeItem(LEGACY_SESSION_HINT_KEY);
  } catch {
    // Storage may be unavailable (private mode); nothing to clean up.
  }
}
