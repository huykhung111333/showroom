// Generic helper for the "count records per status" pattern used across
// admin overview widgets. Add a new resource by calling this with its Prisma
// delegate and status enum values instead of writing N status-filtered
// count() calls.
//
// `where` scopes the aggregate to the caller's visible resources — pass
// resourceScopeWhere(req.actor) so an org only sees its own (and shared)
// counts, never a global cross-tenant total. Omit it for genuinely global
// (system) widgets.
export async function statusCounts(prismaDelegate, statuses, where = undefined) {
  const groups = await prismaDelegate.groupBy({
    by: ["status"],
    _count: { _all: true },
    ...(where ? { where } : {}),
  });
  const byStatus = Object.fromEntries(groups.map((group) => [group.status, group._count._all]));
  const counts = Object.fromEntries(statuses.map((status) => [status.toLowerCase(), byStatus[status] ?? 0]));
  counts.total = statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
  return counts;
}
