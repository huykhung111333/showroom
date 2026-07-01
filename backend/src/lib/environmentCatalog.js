export function environmentIdForKey(key) {
  const match = key.match(/^environments\/(.+)\.hdr$/i);
  if (!match) return null;
  const withoutExtension = match[1];
  const segments = withoutExtension.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const source = segments.length === 1 ? segments[0] : segments[0];
  return source
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/_+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || null;
}

export function environmentNameFromId(id) {
  return id
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
