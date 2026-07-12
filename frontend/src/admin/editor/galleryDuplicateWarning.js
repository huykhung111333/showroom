// Advisory-duplicate helper, kept out of the .jsx so it can be imported by the
// Node test runner (no JSX transform there). It only decides *whether* to warn;
// the component owns the translated copy via t(...). The backend returns
// `duplicateCandidates` on a completed upload — a possibly-empty list of assets
// whose content fingerprint (ETag + size) matches within the same org. It is
// advisory ("có thể trùng"), never proof of exact equality.
export function hasDuplicateCandidates(completed) {
  return (
    Array.isArray(completed?.duplicateCandidates) &&
    completed.duplicateCandidates.length > 0
  );
}

export function duplicateCandidateCount(completed) {
  return hasDuplicateCandidates(completed) ? completed.duplicateCandidates.length : 0;
}
