// In-memory (not IndexedDB) holding pen for a captured-viewport blob between the
// moment "Chụp..." is clicked and the moment the draft is actually saved. Unlike
// the old local-GLB import (which persisted to IndexedDB because a multi-minute
// drag-drop import was expensive to redo after an accidental reload), a capture is
// a one-click instant regenerate — losing it on reload just means re-clicking the
// button, so the extra IndexedDB persistence/recovery machinery isn't worth it here.
export function createLocalCaptureRecord(id, blob, name) {
  return { id, name, size: blob.size, blob, createdAt: Date.now() };
}

// urlManager is injectable so tests can substitute fake create/revoke functions
// instead of touching the real (jsdom-unsupported) URL.createObjectURL.
export function createLocalCaptureRepository(urlManager = {
  create: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
}) {
  const records = new Map(); // id -> record (without objectUrl)
  const activeUrls = new Map(); // id -> objectUrl

  return {
    /** Store a record and allocate an Object URL for it. */
    save(record) {
      records.set(record.id, record);
      const url = urlManager.create(record.blob);
      activeUrls.set(record.id, url);
      return { ...record, objectUrl: url };
    },

    /** Look up a record by id, or null if it was never saved or already deleted. */
    get(id) {
      const record = records.get(id);
      if (!record) return null;
      return { ...record, objectUrl: activeUrls.get(id) ?? null };
    },

    /** Remove a record and revoke its Object URL. */
    delete(id) {
      records.delete(id);
      const url = activeUrls.get(id);
      if (url) {
        urlManager.revoke(url);
        activeUrls.delete(id);
      }
    },

    /** Revoke every active Object URL and forget every record (call on unmount). */
    revokeAll() {
      for (const url of activeUrls.values()) urlManager.revoke(url);
      activeUrls.clear();
      records.clear();
    },
  };
}
