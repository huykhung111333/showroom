const ADMIN_API_KEY_STORAGE_KEY = "showroom_admin_api_key";

export function getStoredAdminApiKey() {
  return window.localStorage.getItem(ADMIN_API_KEY_STORAGE_KEY) ?? "";
}

export function storeAdminApiKey(value) {
  window.localStorage.setItem(ADMIN_API_KEY_STORAGE_KEY, value);
}

export function clearStoredAdminApiKey() {
  window.localStorage.removeItem(ADMIN_API_KEY_STORAGE_KEY);
}
