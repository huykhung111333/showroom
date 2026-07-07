export const PLURAL_SUFFIXES = ["_zero", "_one", "_two", "_few", "_many", "_other"];

export function stripPluralSuffix(key) {
  for (const suffix of PLURAL_SUFFIXES) {
    if (key.endsWith(suffix)) return key.slice(0, -suffix.length);
  }
  return null;
}

export function flatten(value, prefix = "") {
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      Object.assign(out, flatten(val, path));
    } else {
      out[path] = val;
    }
  }
  return out;
}

/**
 * Default plural-equivalence rule (docs/09_I18N_SPEC.md § Key Conventions):
 * a Vietnamese base key (no plural suffix) satisfies an English plural group,
 * and matching Vietnamese plural-suffixed keys satisfy it directly too.
 */
export function coveredByCounterpart(key, counterpartKeySet, counterpartKeysList) {
  if (counterpartKeySet.has(key)) return true;
  const base = stripPluralSuffix(key);
  if (base !== null && counterpartKeySet.has(base)) return true;
  return counterpartKeysList.some((counterpartKey) => stripPluralSuffix(counterpartKey) === key);
}

export function findEmptyValues(flattenedEntries) {
  return Object.entries(flattenedEntries)
    .filter(([, value]) => typeof value === "string" && value.trim() === "")
    .map(([key]) => key);
}

export function findKeyEqualsValue(flattenedEntries) {
  return Object.entries(flattenedEntries)
    .filter(([key, value]) => value === key)
    .map(([key]) => key);
}
