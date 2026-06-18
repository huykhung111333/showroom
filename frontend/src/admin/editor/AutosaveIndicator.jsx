import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function AutosaveIndicator() {
  const autosaveStatus = useProductEditorStore((s) => s.autosaveStatus);
  const lastSavedAt = useProductEditorStore((s) => s.lastSavedAt);

  if (autosaveStatus === "saving") {
    return <span className="pe-autosave pe-autosave--saving">Saving…</span>;
  }
  if (autosaveStatus === "error") {
    return <span className="pe-autosave pe-autosave--error">Save failed</span>;
  }
  if (autosaveStatus === "saved" && lastSavedAt) {
    return (
      <span className="pe-autosave pe-autosave--saved">
        Saved {formatRelative(lastSavedAt)}
      </span>
    );
  }
  return <span className="pe-autosave" />;
}

function formatRelative(date) {
  const secs = Math.round((Date.now() - date.getTime()) / 1000);
  if (secs < 5) return "just now";
  if (secs < 60) return `${secs}s ago`;
  return `${Math.round(secs / 60)}m ago`;
}
