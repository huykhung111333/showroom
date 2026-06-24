import { useEffect, useState } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function AutosaveIndicator() {
  const autosaveStatus = useProductEditorStore((s) => s.autosaveStatus);
  const lastSavedAt = useProductEditorStore((s) => s.lastSavedAt);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (autosaveStatus !== "saved") return;
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, [autosaveStatus, lastSavedAt]);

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
  return <span className="pe-autosave">Saved</span>;
}

function formatRelative(date) {
  const secs = Math.round((Date.now() - date.getTime()) / 1000);
  if (secs < 5) return "just now";
  if (secs < 60) return `${secs}s ago`;
  return `${Math.round(secs / 60)}m ago`;
}
