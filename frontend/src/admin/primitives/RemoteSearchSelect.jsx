import { useEffect, useRef, useState } from "react";

// Debounced remote-search <select> for pickers whose full option set can
// exceed a single list page (organizations, HDR assets, ...) — re-queries the
// server as the admin types instead of fetching one capped page and
// filtering client-side, so the picker can reach any matching record, not
// just the first N. Caller supplies its own field/label wrapper (FormField,
// FieldBlock, ...); this only renders the search box + <select> pair, so it
// composes into either without producing a <label> that wraps two controls.
export function RemoteSearchSelect({
  value,
  // onChange(value, option) — option is the matching {value,label} (or null
  // for the empty option) so callers that need the label (e.g. to resolve an
  // asset's key, not just its id) don't have to keep their own copy of the
  // full option list.
  onChange,
  fetchOptions,
  // Guarantees the current selection stays visible even when a fresh search
  // excludes it (e.g. editing an existing record whose linked option doesn't
  // match whatever the admin just typed) — matches how a plain <select> fed
  // by a fixed list never lost the current value.
  selectedOption = null,
  emptyOptionLabel,
  searchLabel,
  selectLabel,
  selectRef,
  helpText,
  debounceMs = 250,
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState({ options: [], total: 0 });
  const requestIdRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      fetchOptions(query).then((next) => {
        if (requestIdRef.current === requestId) setResult(next);
      });
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [query, fetchOptions, debounceMs]);

  const options = selectedOption && !result.options.some((option) => option.value === selectedOption.value)
    ? [selectedOption, ...result.options]
    : result.options;
  const hasMore = result.total > result.options.length;

  return (
    <div className="admin-remote-select">
      <input
        type="search"
        className="admin-list-search admin-remote-select__search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={searchLabel}
      />
      <select
        ref={selectRef}
        className="admin-select"
        aria-label={selectLabel}
        value={value}
        onChange={(event) => {
          const nextValue = event.target.value;
          onChange(nextValue, options.find((option) => option.value === nextValue) ?? null);
        }}
      >
        {emptyOptionLabel != null && <option value="">{emptyOptionLabel}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {hasMore && helpText && (
        <p className="admin-remote-select__hint admin-muted">{helpText(result.options.length, result.total)}</p>
      )}
    </div>
  );
}
