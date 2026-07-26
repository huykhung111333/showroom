// Opaque keyset-pagination cursor: base64url JSON of the last row's sort key
// (and id, as the unique tie-breaker). Not a security boundary — it only
// ever encodes values already present in the public catalog response.
export function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(token) {
  try {
    const value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}
