import { useEffect, useRef, useState } from "react";

// Range/slider inputs fire a native `input` event (React onChange) on every
// tick while dragging, not just on release. Each store commit here pushes an
// undo-stack entry that deep-clones the whole draft config (see
// useShowroomEditorStore.js pushCommand) — wiring a slider straight to that
// meant dragging cloned the entire draft dozens of times per second. Keep an
// uncommitted local draft for instant visual feedback and only call `onCommit`
// after the drag pauses.
//
// `draft` resets to `committedValue` when the latter changes for a reason
// other than this hook's own debounced commit (e.g. undo/redo, a preset
// load) — done during render, not in an effect, so it doesn't cause an extra
// commit-then-correct render pass.
export function useDebouncedCommit(committedValue, onCommit, delay = 150) {
  const [draft, setDraft] = useState(committedValue);
  const [lastSeenCommitted, setLastSeenCommitted] = useState(committedValue);
  const timeoutRef = useRef(null);
  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  if (committedValue !== lastSeenCommitted) {
    setLastSeenCommitted(committedValue);
    setDraft(committedValue);
  }

  function handleChange(nextValue) {
    setDraft(nextValue);
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onCommit(nextValue), delay);
  }
  return [draft, handleChange];
}
