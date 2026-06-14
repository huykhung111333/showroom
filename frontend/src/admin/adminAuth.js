const ADMIN_TOKEN_KEY = "showroom_admin_token";
const LEGACY_KEY = "showroom_admin_api_key";

export function getStoredAdminApiKey() {
  // Migrate: clear the old static-key entry so it doesn't linger
  if (window.localStorage.getItem(LEGACY_KEY) !== null) {
    window.localStorage.removeItem(LEGACY_KEY);
  }
  return window.localStorage.getItem(ADMIN_TOKEN_KEY) ?? "";
}

export function storeAdminApiKey(value) {
  window.localStorage.setItem(ADMIN_TOKEN_KEY, value);
}

export function clearStoredAdminApiKey() {
  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
}
