import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, Sparkles } from "lucide-react";
import { ReleaseNoteDocument } from "./ReleaseNoteDocument.jsx";
import { shouldRenderReleaseNote } from "./releaseNoteVisibility.js";

export function ReleaseNotesDialog({ labels, notes, onClose, open, variant = "public" }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const visibleHistoryNotes = notes.filter((_, index) => index > 0 && shouldRenderReleaseNote(index, historyExpanded));
  const historyToggleLabel = historyExpanded
    ? (labels.hideHistory ?? labels.history)
    : (labels.showHistory ?? labels.history);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      dialog.focus({ preventScroll: true });
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function requestClose() {
    setHistoryExpanded(false);
    onClose?.();
  }

  return (
    <dialog
      aria-labelledby={titleId}
      className={`release-notes-dialog release-notes-dialog--${variant}${historyExpanded ? " is-history-expanded" : ""}`}
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}
      ref={dialogRef}
      tabIndex={-1}
    >
      <div className="release-notes-dialog__header">
        <div>
          <p>{labels.eyebrow}</p>
          <h1 id={titleId}>{labels.title}</h1>
        </div>
      </div>
      <div className="release-notes-dialog__body">
        {notes.slice(0, 1).map((note) => (
          <article className="release-notes-dialog__note is-latest" key={note.id}>
            <div className="release-notes-dialog__note-meta">
              <span className="release-notes-dialog__status"><Sparkles aria-hidden="true" />{labels.latest ?? labels.eyebrow}</span>
              <time dateTime={note.publishedAt}><CalendarDays aria-hidden="true" />{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(note.publishedAt))}</time>
            </div>
            <h2>{note.title}</h2>
            <ReleaseNoteDocument document={note.body} images={note.images} />
          </article>
        ))}
        {notes.length > 1 ? (
          <div className="release-notes-dialog__history-divider">
            <button
              aria-controls="release-notes-history"
              aria-expanded={historyExpanded}
              className="release-notes-dialog__history-toggle"
              onClick={() => setHistoryExpanded((expanded) => !expanded)}
              type="button"
            >
              {historyToggleLabel}
            </button>
          </div>
        ) : null}
        {historyExpanded ? (
          <div className="release-notes-dialog__history-list" id="release-notes-history">
            {visibleHistoryNotes.map((note) => (
              <article className="release-notes-dialog__note is-history" key={note.id}>
                <div className="release-notes-dialog__note-meta">
                  <time dateTime={note.publishedAt}><CalendarDays aria-hidden="true" />{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(note.publishedAt))}</time>
                </div>
                <h2>{note.title}</h2>
                <ReleaseNoteDocument document={note.body} images={note.images} />
              </article>
            ))}
          </div>
        ) : null}
      </div>
      <div className="release-notes-dialog__footer">
        <button className="release-notes-dialog__acknowledge" onClick={requestClose} type="button">{labels.acknowledge}</button>
      </div>
    </dialog>
  );
}
