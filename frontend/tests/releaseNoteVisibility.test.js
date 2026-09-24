import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getUnseenReleaseNoteIds,
  markReleaseNotesSeen,
  readSeenReleaseNoteIds,
  shouldRenderReleaseNote,
} from "../src/release-notes/releaseNoteVisibility.js";
import {
  EMPTY_RELEASE_NOTE_DOCUMENT,
  getReleaseNoteChangeType,
  toStoredReleaseNoteDocument,
} from "../src/release-notes/releaseNoteDocument.js";

const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const releaseNotesDialogSource = readFileSync(new URL("../src/release-notes/ReleaseNotesDialog.jsx", import.meta.url), "utf8");
const releaseNotesPageSource = readFileSync(new URL("../src/admin/ReleaseNotesPage.jsx", import.meta.url), "utf8");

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

test("earlier release notes stay hidden until the history toggle is expanded", () => {
  assert.deepEqual([0, 1, 2].map((index) => shouldRenderReleaseNote(index, false)), [true, false, false]);
  assert.deepEqual([0, 1, 2].map((index) => shouldRenderReleaseNote(index, true)), [true, true, true]);
});

test("release note change labels resolve to distinct semantic types", () => {
  assert.equal(getReleaseNoteChangeType("Mới"), "new");
  assert.equal(getReleaseNoteChangeType("Cải thiện"), "improved");
  assert.equal(getReleaseNoteChangeType("Cập nhật"), "updated");
  assert.equal(getReleaseNoteChangeType("Thay đổi"), "changed");
  assert.equal(getReleaseNoteChangeType("Đã xoá"), "removed");
  assert.equal(getReleaseNoteChangeType("Chuyển dịch"), "moved");
  assert.equal(getReleaseNoteChangeType("Nội dung thường"), null);
});

test("a closed public release-notes dialog is not rendered after acknowledgement", () => {
  assert.match(
    styles,
    /\.public-site--landing \.release-notes-dialog:not\(\[open\]\)\s*\{\s*display:\s*none\s*;/,
  );
});

test("the latest public release note uses the public UI sans-serif hierarchy", () => {
  assert.match(styles, /Release notes follow the public UI's sans-serif hierarchy/);
  assert.match(styles, /\.public-site--landing \.release-notes-dialog__note\.is-latest h2\s*\{[^}]*font-family:\s*"Segoe UI", Arial, sans-serif/);
  assert.match(styles, /\.public-site--landing \.release-notes-dialog__note\.is-latest h2\s*\{[^}]*font-size:\s*1\.2rem/);
  assert.match(styles, /\.public-site--landing \.release-note-document\s*\{[^}]*font-size:\s*0\.92rem/);
  assert.match(styles, /\.public-site--landing \.release-note-document__change-label\s*\{[^}]*font-size:\s*0\.62rem/);
});

test("the admin release-notes dialog uses the Admin theme tokens and compact status metadata", () => {
  assert.match(releaseNotesDialogSource, /release-notes-dialog--\$\{variant\}/);
  assert.match(styles, /\/\* Admin release-note dialog: compact operational update feed\. \*\//);
  assert.match(styles, /\.release-notes-dialog--admin\s*\{[^}]*color:\s*var\(--adm-text\)/);
  assert.match(styles, /\.release-notes-dialog--admin\s*\{[^}]*background:\s*var\(--adm-panel\)/);
  assert.match(styles, /\.release-notes-dialog--admin \.release-notes-dialog__status\s*\{[^}]*background:\s*var\(--adm-green\)/);
  assert.match(styles, /\.release-notes-dialog--admin \.release-notes-dialog__body\s*\{[^}]*scrollbar-color:\s*rgb\(var\(--adm-scrollbar-thumb-rgb\)\)/);
});

test("the release-notes dialog receives initial focus instead of its first content link", () => {
  assert.match(releaseNotesDialogSource, /dialog\.focus\(\{ preventScroll: true \}\)/);
  assert.match(releaseNotesDialogSource, /tabIndex=\{-1\}/);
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

test("the editor's empty document is valid Tiptap content", () => {
  assert.deepEqual(EMPTY_RELEASE_NOTE_DOCUMENT, {
    type: "doc",
    content: [{ type: "paragraph" }],
  });
});

test("the release-note toolbar checks the matching Tiptap command before rendering", () => {
  assert.match(releaseNotesPageSource, /\[Bold, "bold", "toggleBold"/);
  assert.match(releaseNotesPageSource, /\.focus\(\)\[command\]\(\)\.run\(\)/);
  assert.doesNotMatch(releaseNotesPageSource, /\.focus\(\)\[name\]\\?\.?\(\)\.run\(\)/);
});
