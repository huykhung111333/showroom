export function parseProductEnvironmentMigrationArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const apply = args.includes("--apply");
  if (apply && !args.includes("--confirm-apply")) {
    throw new Error("--apply requires --confirm-apply");
  }
  const mappingPath = args.find((arg) => arg.startsWith("--mapping="))?.slice("--mapping=".length) || null;
  return { apply, includePublished: args.includes("--include-published"), mappingPath };
}
