const ADMIN_SESSION_HINT_KEY = "showroom.adminSession";

export function hasAdminSessionHint(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(ADMIN_SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAdminSessionHint(active, storage = globalThis.localStorage) {
  try {
    if (active) storage?.setItem(ADMIN_SESSION_HINT_KEY, "1");
    else storage?.removeItem(ADMIN_SESSION_HINT_KEY);
  } catch {
    // Storage can be unavailable; the server-side session stays authoritative.
  }
}
