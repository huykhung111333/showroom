import { Fragment, useEffect, useRef } from "react";
import { CalendarDays, History, Sparkles, X } from "lucide-react";
import { ReleaseNoteDocument } from "./ReleaseNoteDocument.jsx";
import { getReleaseNoteCardState } from "./releaseNoteVisibility.js";

export function ReleaseNotesDialog({ labels, notes, onClose, open }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function requestClose() {
    onClose?.();
  }

  return (
    <dialog
      aria-labelledby="release-notes-dialog-title"
      className="release-notes-dialog"
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}
      ref={dialogRef}
    >
      <div className="release-notes-dialog__header">
        <div>
          <p>{labels.eyebrow}</p>
          <h1 id="release-notes-dialog-title">{labels.title}</h1>
        </div>
        <button aria-label={labels.close} className="release-notes-dialog__close" onClick={requestClose} type="button">
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="release-notes-dialog__body">
        {notes.map((note, index) => {
          const { isLatest, showHistoryDivider } = getReleaseNoteCardState(index);
          return <Fragment key={note.id}>
            {showHistoryDivider ? <div className="release-notes-dialog__history-divider"><History aria-hidden="true" /><span>{labels.history}</span></div> : null}
            <article className={`release-notes-dialog__note${isLatest ? " is-latest" : " is-history"}`}>
              <div className="release-notes-dialog__note-meta">
                {isLatest ? <span className="release-notes-dialog__status"><Sparkles aria-hidden="true" />{labels.latest ?? labels.eyebrow}</span> : null}
                <time dateTime={note.publishedAt}><CalendarDays aria-hidden="true" />{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(note.publishedAt))}</time>
              </div>
              <h2>{note.title}</h2>
              <ReleaseNoteDocument document={note.body} images={note.images} />
            </article>
          </Fragment>;
        })}
      </div>
      <div className="release-notes-dialog__footer">
        <button className="release-notes-dialog__acknowledge" onClick={requestClose} type="button">{labels.acknowledge}</button>
      </div>
    </dialog>
  );
}
