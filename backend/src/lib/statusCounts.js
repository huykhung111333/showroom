// Generic helper for the "count records per status" pattern used across
// admin overview widgets. Add a new resource by calling this with its Prisma
// delegate and status enum values instead of writing N status-filtered
// count() calls.
export async function statusCounts(prismaDelegate, statuses) {
  const groups = await prismaDelegate.groupBy({
    by: ["status"],
    _count: { _all: true },
  });
  const byStatus = Object.fromEntries(groups.map((group) => [group.status, group._count._all]));
  const counts = Object.fromEntries(statuses.map((status) => [status.toLowerCase(), byStatus[status] ?? 0]));
  counts.total = statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
  return counts;
}
