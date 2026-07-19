export const ADMIN_SIDEBAR_MODE_STORAGE_KEY = "showroom.admin.sidebar-mode";

export const ADMIN_SIDEBAR_MODES = Object.freeze({
  EXPANDED: "expanded",
  RAIL: "rail",
});

function getStorage(storage) {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

export function readAdminSidebarMode(storage) {
  try {
    return getStorage(storage)?.getItem(ADMIN_SIDEBAR_MODE_STORAGE_KEY) === ADMIN_SIDEBAR_MODES.RAIL
      ? ADMIN_SIDEBAR_MODES.RAIL
      : ADMIN_SIDEBAR_MODES.EXPANDED;
  } catch {
    return ADMIN_SIDEBAR_MODES.EXPANDED;
  }
}

export function writeAdminSidebarMode(mode, storage) {
  if (!Object.values(ADMIN_SIDEBAR_MODES).includes(mode)) return;
  try {
    getStorage(storage)?.setItem(ADMIN_SIDEBAR_MODE_STORAGE_KEY, mode);
  } catch {
    // A blocked browser storage policy must not prevent navigation from working.
  }
}
