const STORAGE_KEY = "showroom.release-notes.seen-v1";
const MAX_STORED_IDS = 500;

export function getReleaseNoteCardState(index) {
  return { isLatest: index === 0, showHistoryDivider: index === 1 };
}

export function getUnseenReleaseNoteIds(notes, storage = window.localStorage) {
  const seenIds = readSeenReleaseNoteIds(storage);
  return notes.map((note) => note.id).filter((id) => !seenIds.has(id));
}

export function markReleaseNotesSeen(noteIds, storage = window.localStorage) {
  const next = [...readSeenReleaseNoteIds(storage), ...noteIds]
    .filter((id, index, values) => typeof id === "string" && id && values.indexOf(id) === index)
    .slice(-MAX_STORED_IDS);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private browsing or quota errors must not block the public experience.
  }
}

export function readSeenReleaseNoteIds(storage = window.localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string" && id) : []);
  } catch {
    return new Set();
  }
}
