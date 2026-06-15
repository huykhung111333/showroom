const DB_NAME = "showroom-local-products";
const DB_VERSION = 1;
const STORE_NAME = "local-products";

/**
 * Pure: builds a local-product record (no DB, no Object URL).
 * id is caller-supplied so the store and the React state stay in sync.
 */
export function createLocalProductRecord(id, blob, name) {
  return {
    id,
    name,
    size: blob.size,
    blob,
    objectUrl: null,
    createdAt: Date.now(),
  };
}

/**
 * Open the IndexedDB and return a bound repository.
 * For testing, use buildLocalProductRepository() with a mock db instead.
 *
 * @returns {Promise<LocalProductRepository>}
 */
export async function openLocalProductRepository() {
  const db = await openIDB(globalThis.indexedDB);
  const urlManager = {
    create: (blob) => URL.createObjectURL(blob),
    revoke: (url) => URL.revokeObjectURL(url),
  };
  return buildLocalProductRepository(db, urlManager);
}

/**
 * Build a repository from an already-open IDBDatabase and an object-URL manager.
 * Exported so tests can inject in-memory substitutes.
 *
 * @param {IDBDatabase} db
 * @param {{ create: (blob: Blob) => string, revoke: (url: string) => void }} urlManager
 * @returns {LocalProductRepository}
 */
export function buildLocalProductRepository(db, urlManager) {
  const activeUrls = new Map(); // id → objectUrl

  return {
    /** Persist a record (Blob) to IndexedDB and allocate an Object URL. */
    async save(record) {
      await idbPut(db, STORE_NAME, record);
      const url = urlManager.create(record.blob);
      activeUrls.set(record.id, url);
      return { ...record, objectUrl: url };
    },

    /** Load all persisted records and recreate Object URLs. */
    async loadAll() {
      const records = await idbGetAll(db, STORE_NAME);
      return records.map((r) => {
        const existing = activeUrls.get(r.id);
        if (existing) return { ...r, objectUrl: existing };
        const url = urlManager.create(r.blob);
        activeUrls.set(r.id, url);
        return { ...r, objectUrl: url };
      });
    },

    /** Remove a record and revoke its Object URL. */
    async delete(id) {
      await idbDelete(db, STORE_NAME, id);
      const url = activeUrls.get(id);
      if (url) {
        urlManager.revoke(url);
        activeUrls.delete(id);
      }
    },

    /** Remove all records and revoke all active Object URLs. */
    async clearAll() {
      await idbClear(db, STORE_NAME);
      for (const url of activeUrls.values()) urlManager.revoke(url);
      activeUrls.clear();
    },

    /** Revoke all active Object URLs without touching IndexedDB (call on unmount). */
    revokeAll() {
      for (const url of activeUrls.values()) urlManager.revoke(url);
      activeUrls.clear();
    },
  };
}

// ---------------------------------------------------------------------------
// IndexedDB helpers (Promise wrappers)
// ---------------------------------------------------------------------------

function openIDB(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbClear(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
