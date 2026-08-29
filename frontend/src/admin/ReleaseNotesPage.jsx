import { useEffect, useMemo, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Archive, Bold, CheckSquare, Eye, ImagePlus, Italic, Link2, List, ListOrdered, Plus, Save, Send, Undo2, Redo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AdminError } from "./AdminCommon";
import {
  archiveReleaseNote,
  createReleaseNote,
  loadAdminAssetsPage,
  loadAdminReleaseNotes,
  publishReleaseNote,
  updateReleaseNote,
} from "./adminApi";
import { EMPTY_RELEASE_NOTE_DOCUMENT, toEditorDocument, toStoredReleaseNoteDocument } from "../release-notes/releaseNoteDocument.js";
import { ReleaseNotesDialog } from "../release-notes/ReleaseNotesDialog.jsx";
import "./releaseNotes.css";

const EDITOR_EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    blockquote: false,
    codeBlock: false,
    code: false,
    horizontalRule: false,
    hardBreak: false,
    strike: false,
  }),
  Link.configure({
    openOnClick: false,
    autolink: false,
    linkOnPaste: true,
    protocols: ["http", "https"],
    validate: (href) => /^https?:\/\//i.test(href),
  }),
  Image.configure({ allowBase64: false, inline: false }),
  TaskList,
  TaskItem.configure({ nested: true }),
];

export function ReleaseNotesPage({ adminApiKey }) {
  const { t, i18n } = useTranslation("admin");
  const [notes, setNotes] = useState([]);
  const [selected, setSelected] = useState(null);
  const [title, setTitle] = useState("");
  const [assets, setAssets] = useState([]);
  const [selectedImageId, setSelectedImageId] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [state, setState] = useState({ loading: true, saving: false, error: null });
  const assetsById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const canEdit = !selected || selected.status === "DRAFT";
  const editor = useEditor({ extensions: EDITOR_EXTENSIONS, content: EMPTY_RELEASE_NOTE_DOCUMENT, editorProps: { attributes: { class: "release-note-editor__content", "aria-label": t("releaseNotes.editorLabel") } } });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      loadAdminReleaseNotes(adminApiKey, { limit: 100, signal: controller.signal }),
      loadAdminAssetsPage(adminApiKey, { kind: "IMAGE", status: "READY", excludePreviewOutputs: true, limit: 100, signal: controller.signal }),
    ]).then(([notePage, assetPage]) => {
      setNotes(notePage.data);
      setAssets(assetPage.data);
      setState({ loading: false, saving: false, error: null });
    }).catch((error) => {
      if (error.name !== "AbortError") setState({ loading: false, saving: false, error });
    });
    return () => controller.abort();
  }, [adminApiKey]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(canEdit);
    editor.commands.setContent(toEditorDocument(selected?.body ?? EMPTY_RELEASE_NOTE_DOCUMENT, assetsById));
    setTitle(selected?.title ?? "");
  }, [assetsById, canEdit, editor, selected]);

  function createDraft() {
    setSelected(null);
    setTitle("");
    setLinkUrl("");
    setImageAlt("");
    setSelectedImageId("");
    editor?.commands.setContent(EMPTY_RELEASE_NOTE_DOCUMENT);
  }

  function selectNote(note) {
    setSelected(note);
    setLinkUrl("");
    setImageAlt("");
    setSelectedImageId("");
  }

  async function save() {
    if (!editor || !title.trim()) return;
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const payload = { title: title.trim(), body: toStoredReleaseNoteDocument(editor.getJSON()) };
      const saved = selected ? await updateReleaseNote(selected.id, payload, adminApiKey) : await createReleaseNote(payload, adminApiKey);
      setSelected(saved);
      setNotes((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      setState((current) => ({ ...current, saving: false }));
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  async function publish() {
    if (!selected?.id) return;
    await runAction(() => publishReleaseNote(selected.id, adminApiKey));
  }

  async function archive() {
    if (!selected?.id) return;
    await runAction(() => archiveReleaseNote(selected.id, adminApiKey));
  }

  async function runAction(action) {
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const saved = await action();
      setSelected(saved);
      setNotes((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      setState((current) => ({ ...current, saving: false }));
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  function insertImage() {
    const asset = assetsById.get(selectedImageId);
    if (!editor || !asset || !imageAlt.trim()) return;
    editor.chain().focus().setImage({ src: asset.publicUrl, alt: imageAlt.trim(), title: asset.id }).run();
    setSelectedImageId("");
    setImageAlt("");
  }

  function applyLink() {
    if (!editor || !/^https?:\/\//i.test(linkUrl)) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href: linkUrl.trim() }).run();
    setLinkUrl("");
  }

  const dateFormatter = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  const previewNote = {
    id: selected?.id ?? "draft-preview",
    title: title.trim() || t("releaseNotes.newTitle"),
    body: toStoredReleaseNoteDocument(editor?.getJSON() ?? EMPTY_RELEASE_NOTE_DOCUMENT),
    publishedAt: selected?.publishedAt ?? new Date().toISOString(),
    images: assets.map((asset) => ({ id: asset.id, url: asset.publicUrl })),
  };

  return (
    <section className="release-notes-page" aria-labelledby="release-notes-title">
      <ReleaseNotesDialog
        labels={{
          eyebrow: t("releaseNotes.previewEyebrow"),
          title: t("releaseNotes.previewTitle"),
          latest: t("releaseNotes.modalLatest"),
          history: t("releaseNotes.modalHistory"),
          showHistory: t("releaseNotes.modalShowHistory"),
          hideHistory: t("releaseNotes.modalHideHistory"),
          close: t("releaseNotes.modalClose"),
          acknowledge: t("releaseNotes.previewClose"),
        }}
        notes={[previewNote]}
        onClose={() => setPreviewOpen(false)}
        open={previewOpen}
        variant="admin"
      />
      <aside className="release-notes-page__history" aria-label={t("releaseNotes.historyLabel")}>
        <div className="release-notes-page__history-header">
          <div><p>{t("releaseNotes.kicker")}</p><h2>{t("releaseNotes.historyTitle")}</h2></div>
          <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={createDraft}><Plus size={15} />{t("releaseNotes.new")}</button>
        </div>
        {state.loading && <p className="admin-muted">{t("releaseNotes.loading")}</p>}
        {!state.loading && notes.length === 0 && <p className="admin-muted">{t("releaseNotes.empty")}</p>}
        <div className="release-notes-page__history-list">
          {notes.map((note) => (
            <button key={note.id} type="button" className={`release-notes-page__history-item${selected?.id === note.id ? " is-active" : ""}`} onClick={() => selectNote(note)}>
              <strong>{note.title}</strong>
              <span>{t(`releaseNotes.status.${note.status}`)}</span>
              <time dateTime={note.publishedAt ?? note.createdAt}>{dateFormatter.format(new Date(note.publishedAt ?? note.createdAt))}</time>
            </button>
          ))}
        </div>
      </aside>

      <div className="release-notes-page__workspace">
        <header className="release-notes-page__header">
          <div><p>{t("releaseNotes.kicker")}</p><h1 id="release-notes-title">{selected ? selected.title : t("releaseNotes.newTitle")}</h1></div>
          {selected && <span className={`release-notes-page__status is-${selected.status.toLowerCase()}`}>{t(`releaseNotes.status.${selected.status}`)}</span>}
        </header>
        {state.error && <AdminError error={state.error} onDismiss={() => setState((current) => ({ ...current, error: null }))} />}
        <label className="release-note-editor__title"><span>{t("releaseNotes.titleLabel")}</span><input value={title} disabled={!canEdit || state.saving} maxLength={180} onChange={(event) => setTitle(event.target.value)} placeholder={t("releaseNotes.titlePlaceholder")} /></label>
        <RichTextToolbar editor={editor} canEdit={canEdit} linkUrl={linkUrl} onLinkUrlChange={setLinkUrl} onApplyLink={applyLink} />
        <EditorContent editor={editor} className={`release-note-editor${canEdit ? "" : " is-read-only"}`} />
        {canEdit && <ImageInsert assets={assets} selectedImageId={selectedImageId} imageAlt={imageAlt} onSelectImage={setSelectedImageId} onAltChange={setImageAlt} onInsert={insertImage} />}
        <footer className="release-notes-page__actions">
          <button type="button" className="admin-assets-button" disabled={!editor} onClick={() => setPreviewOpen(true)}><Eye size={15} />{t("releaseNotes.preview")}</button>
          {canEdit && <button type="button" className="admin-assets-button admin-assets-button--primary" disabled={state.saving || !title.trim()} onClick={save}><Save size={15} />{t("releaseNotes.save")}</button>}
          {selected?.status === "DRAFT" && <button type="button" className="admin-assets-button" disabled={state.saving} onClick={publish}><Send size={15} />{t("releaseNotes.publish")}</button>}
          {selected?.status === "PUBLISHED" && <button type="button" className="admin-assets-button admin-assets-button--danger" disabled={state.saving} onClick={archive}><Archive size={15} />{t("releaseNotes.archive")}</button>}
        </footer>
      </div>
    </section>
  );
}

function RichTextToolbar({ editor, canEdit, linkUrl, onLinkUrlChange, onApplyLink }) {
  const { t } = useTranslation("admin");
  if (!editor) return null;
  const buttons = [
    [Bold, "bold", () => editor.chain().focus().toggleBold().run()],
    [Italic, "italic", () => editor.chain().focus().toggleItalic().run()],
    [List, "bulletList", () => editor.chain().focus().toggleBulletList().run()],
    [ListOrdered, "orderedList", () => editor.chain().focus().toggleOrderedList().run()],
    [CheckSquare, "taskList", () => editor.chain().focus().toggleTaskList().run()],
    [Undo2, "undo", () => editor.chain().focus().undo().run()],
    [Redo2, "redo", () => editor.chain().focus().redo().run()],
  ];
  return <div className="release-note-editor__toolbar" aria-label={t("releaseNotes.toolbarLabel")}>
    <select disabled={!canEdit} value={editor.getAttributes("heading").level ?? "paragraph"} onChange={(event) => event.target.value === "paragraph" ? editor.chain().focus().setParagraph().run() : editor.chain().focus().toggleHeading({ level: Number(event.target.value) }).run()}>
      <option value="paragraph">{t("releaseNotes.paragraph")}</option><option value="2">H2</option><option value="3">H3</option><option value="4">H4</option>
    </select>
    {buttons.map(([Icon, name, onClick]) => <button key={name} type="button" disabled={!canEdit || !editor.can().chain().focus()[name === "bulletList" ? "toggleBulletList" : name === "orderedList" ? "toggleOrderedList" : name === "taskList" ? "toggleTaskList" : name]().run()} className={editor.isActive(name) ? "is-active" : ""} onClick={onClick} aria-label={t(`releaseNotes.${name}`)} title={t(`releaseNotes.${name}`)}><Icon size={16} /></button>)}
    <div className="release-note-editor__link"><Link2 size={15} /><input disabled={!canEdit} value={linkUrl} onChange={(event) => onLinkUrlChange(event.target.value)} placeholder="https://" aria-label={t("releaseNotes.linkUrl")} /><button type="button" disabled={!canEdit || !/^https?:\/\//i.test(linkUrl)} onClick={onApplyLink}>{t("releaseNotes.addLink")}</button></div>
  </div>;
}

function ImageInsert({ assets, selectedImageId, imageAlt, onSelectImage, onAltChange, onInsert }) {
  const { t } = useTranslation("admin");
  return <section className="release-note-editor__image-insert" aria-label={t("releaseNotes.imageLabel")}><ImagePlus size={18} /><select value={selectedImageId} onChange={(event) => onSelectImage(event.target.value)}><option value="">{t("releaseNotes.chooseImage")}</option>{assets.map((asset) => <option value={asset.id} key={asset.id}>{asset.metadata?.name ?? asset.key}</option>)}</select><input value={imageAlt} maxLength={300} onChange={(event) => onAltChange(event.target.value)} placeholder={t("releaseNotes.imageAlt")} /><button type="button" className="admin-assets-button" disabled={!selectedImageId || !imageAlt.trim()} onClick={onInsert}>{t("releaseNotes.insertImage")}</button></section>;
}
