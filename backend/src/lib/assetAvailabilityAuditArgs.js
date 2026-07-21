const KINDS = new Set(["MODEL", "HDR", "IMAGE", "OTHER"]);
const STATUSES = new Set(["PENDING", "READY", "INVALID", "MISSING"]);

export function parseAssetAvailabilityAuditArgs(argv) {
  const value = (prefix) => argv.find((entry) => entry.startsWith(prefix))?.slice(prefix.length) ?? null;
  const apply = argv.includes("--apply");
  if (apply && !argv.includes("--confirm-apply")) throw new Error("--apply requires --confirm-apply");
  const limit = Number(value("--limit=") ?? 100);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("--limit must be an integer from 1 to 500");
  const kind = value("--kind=");
  const status = value("--status=");
  if (kind && !KINDS.has(kind)) throw new Error("Invalid --kind");
  if (status && !STATUSES.has(status)) throw new Error("Invalid --status");
  return { apply, after: value("--after="), limit, kind, status };
}
