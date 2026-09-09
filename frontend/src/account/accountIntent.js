import { normalizeReturnTo } from "./returnPath.js";

const KEY = "showroom.accountIntent";
const TTL_MS = 15 * 60 * 1000;

export function saveAccountIntent(intent, storage = globalThis.sessionStorage, now = Date.now()) {
  if (!isValidIntent(intent)) return false;
  try {
    storage?.setItem(KEY, JSON.stringify({ ...intent, expiresAt: now + TTL_MS }));
    return true;
  } catch { return false; }
}

export function readAccountIntent(storage = globalThis.sessionStorage, now = Date.now()) {
  try {
    const value = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (!value || value.expiresAt <= now || !isValidIntent(value)) { storage?.removeItem(KEY); return null; }
    return value;
  } catch { return null; }
}

export function consumeAccountIntent(storage = globalThis.sessionStorage, now = Date.now()) {
  const intent = readAccountIntent(storage, now);
  try { storage?.removeItem(KEY); } catch { /* storage is optional */ }
  return intent;
}

export function consumeAccountIntentOfKind(kind, storage = globalThis.sessionStorage, now = Date.now()) {
  const intent = readAccountIntent(storage, now);
  if (!intent || intent.kind !== kind) return null;
  try { storage?.removeItem(KEY); } catch { /* storage is optional */ }
  return intent;
}

export function discardAccountIntent(intent, storage = globalThis.sessionStorage, now = Date.now()) {
  const stored = readAccountIntent(storage, now);
  if (!stored || !intent || stored.kind !== intent.kind || stored.targetType !== intent.targetType || stored.targetId !== intent.targetId) return false;
  try { storage?.removeItem(KEY); } catch { /* storage is optional */ }
  return true;
}

function isValidIntent(value) {
  return value && ["favorite", "review", "comment"].includes(value.kind)
    && ["PRODUCT", "SHOWROOM"].includes(value.targetType)
    && typeof value.targetId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value.targetId)
    && typeof value.returnTo === "string" && normalizeReturnTo(value.returnTo) === value.returnTo
    && (!value.draft || typeof value.draft === "object");
}
