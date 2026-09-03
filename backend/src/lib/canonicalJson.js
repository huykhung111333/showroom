export function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON requires finite numbers");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index)) throw new TypeError("Canonical JSON rejects sparse arrays");
    }
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (typeof value !== "object" || value instanceof Date) throw new TypeError("Unsupported canonical JSON value");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Canonical JSON requires plain objects");
  return `{${Object.keys(value).sort().map((key) => {
    if (value[key] === undefined) throw new TypeError("Canonical JSON rejects undefined");
    return `${JSON.stringify(key)}:${canonicalJson(value[key])}`;
  }).join(",")}}`;
}
