import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { ReleaseNoteDocument } from "./ReleaseNoteDocument.jsx";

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
        {notes.map((note, index) => (
          <article className="release-notes-dialog__note" key={note.id}>
            {index > 0 ? <p className="release-notes-dialog__history">{labels.history}</p> : null}
            <h2>{note.title}</h2>
            <time dateTime={note.publishedAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(note.publishedAt))}</time>
            <ReleaseNoteDocument document={note.body} images={note.images} />
          </article>
        ))}
      </div>
      <div className="release-notes-dialog__footer">
        <button className="release-notes-dialog__acknowledge" onClick={requestClose} type="button">{labels.acknowledge}</button>
      </div>
    </dialog>
  );
}
