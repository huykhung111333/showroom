import assert from "node:assert/strict";
import test from "node:test";
import {
  getReleaseNoteCardState,
  getUnseenReleaseNoteIds,
  markReleaseNotesSeen,
  readSeenReleaseNoteIds,
} from "../src/release-notes/releaseNoteVisibility.js";
import { toStoredReleaseNoteDocument } from "../src/release-notes/releaseNoteDocument.js";

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test("new published release notes remain unseen until the modal is dismissed", () => {
  const storage = createStorage();
  const notes = [{ id: "newest" }, { id: "older" }];
  assert.deepEqual(getUnseenReleaseNoteIds(notes, storage), ["newest", "older"]);

  markReleaseNotesSeen(notes.map((note) => note.id), storage);
  assert.deepEqual(getUnseenReleaseNoteIds(notes, storage), []);
  assert.deepEqual(getUnseenReleaseNoteIds([{ id: "later" }, ...notes], storage), ["later"]);
});

test("malformed saved browser data does not block release notes", () => {
  const storage = createStorage({ "showroom.release-notes.seen-v1": "not-json" });
  assert.equal(readSeenReleaseNoteIds(storage).size, 0);
  assert.deepEqual(getUnseenReleaseNoteIds([{ id: "note" }], storage), ["note"]);
});

test("only the newest note is highlighted and history starts once", () => {
  assert.deepEqual([0, 1, 2].map(getReleaseNoteCardState), [
    { isLatest: true, showHistoryDivider: false },
    { isLatest: false, showHistoryDivider: true },
    { isLatest: false, showHistoryDivider: false },
  ]);
});

test("editor-only Tiptap attributes are removed before a release note is persisted", () => {
  assert.deepEqual(toStoredReleaseNoteDocument({
    type: "doc",
    content: [{
      type: "orderedList", attrs: { start: 1, type: null }, content: [{
        type: "listItem", content: [{ type: "paragraph", content: [{
          type: "text", text: "Read more", marks: [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "noopener" } }],
        }] }],
      }],
    }],
  }), {
    type: "doc",
    content: [{ type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Read more", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] }] }] }],
  });
});

test("an untouched editor document serializes to a valid empty paragraph", () => {
  assert.deepEqual(toStoredReleaseNoteDocument({
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
  }), { type: "doc", content: [{ type: "paragraph", content: [] }] });
});
