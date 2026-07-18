import { fileURLToPath } from "node:url";

export const AUDIT_FINDING_CODES = Object.freeze({
  NO_EFFECTIVE_ROLE: "NO_EFFECTIVE_ROLE",
  MULTIPLE_SYSTEM_ROLES: "MULTIPLE_SYSTEM_ROLES",
  MULTIPLE_ACTIVE_ORG_MEMBERSHIPS: "MULTIPLE_ACTIVE_ORG_MEMBERSHIPS",
  MIXED_SYSTEM_AND_ORG_ROLES: "MIXED_SYSTEM_AND_ORG_ROLES",
});

const FINDING_ORDER = Object.freeze([
  AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE,
  AUDIT_FINDING_CODES.MULTIPLE_SYSTEM_ROLES,
  AUDIT_FINDING_CODES.MULTIPLE_ACTIVE_ORG_MEMBERSHIPS,
  AUDIT_FINDING_CODES.MIXED_SYSTEM_AND_ORG_ROLES,
]);

const REQUIRED_RESOLUTIONS = Object.freeze({
  [AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE]:
    "Human must assign exactly one system role or one active organization membership.",
  [AUDIT_FINDING_CODES.MULTIPLE_SYSTEM_ROLES]:
    "Human must retain exactly one system role.",
  [AUDIT_FINDING_CODES.MULTIPLE_ACTIVE_ORG_MEMBERSHIPS]:
    "Human must retain exactly one active organization membership.",
  [AUDIT_FINDING_CODES.MIXED_SYSTEM_AND_ORG_ROLES]:
    "Human must retain either one system role or one active organization membership, not both.",
});

const READ_ONLY_USER_PROJECTION = Object.freeze({
  select: {
    id: true,
    systemRoles: { select: { role: true } },
    memberships: {
      select: {
        role: true,
        status: true,
        organization: { select: { status: true } },
      },
    },
  },
  orderBy: { id: "asc" },
});

export function classifyAccountRoleAmbiguities(users) {
  const idsByFinding = new Map(FINDING_ORDER.map((code) => [code, []]));
  const ambiguousUserIds = new Set();

  for (const user of users) {
    const systemRoleCount = user.systemRoles?.length ?? 0;
    const activeMembershipCount = (user.memberships ?? []).filter(
      (membership) =>
        membership.status === "ACTIVE" && membership.organization?.status === "ACTIVE",
    ).length;

    const findings = [];
    if (systemRoleCount === 0 && activeMembershipCount === 0) {
      findings.push(AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE);
    }
    if (systemRoleCount > 1) {
      findings.push(AUDIT_FINDING_CODES.MULTIPLE_SYSTEM_ROLES);
    }
    if (activeMembershipCount > 1) {
      findings.push(AUDIT_FINDING_CODES.MULTIPLE_ACTIVE_ORG_MEMBERSHIPS);
    }
    if (systemRoleCount > 0 && activeMembershipCount > 0) {
      findings.push(AUDIT_FINDING_CODES.MIXED_SYSTEM_AND_ORG_ROLES);
    }

    for (const code of findings) {
      idsByFinding.get(code).push(user.id);
      ambiguousUserIds.add(user.id);
    }
  }

  return {
    totalUsersScanned: users.length,
    ambiguousUserCount: ambiguousUserIds.size,
    findings: FINDING_ORDER.map((code) => {
      const userIds = idsByFinding.get(code).sort();
      return {
        code,
        count: userIds.length,
        userIds,
        requiredResolution: REQUIRED_RESOLUTIONS[code],
      };
    }),
  };
}

export async function auditExistingAccountRoles(client, { write = console.log } = {}) {
  const users = await client.user.findMany(READ_ONLY_USER_PROJECTION);
  const report = classifyAccountRoleAmbiguities(users);
  write(JSON.stringify(report, null, 2));
  return { report, exitCode: report.ambiguousUserCount > 0 ? 2 : 0 };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || args[0] !== "--dry-run") {
    console.error("Usage: node scripts/auditAccountTypes.js --dry-run");
    process.exitCode = 1;
    return;
  }

  let client;
  try {
    ({ default: client } = await import("../src/lib/prisma.js"));
    const result = await auditExistingAccountRoles(client);
    process.exitCode = result.exitCode;
  } catch {
    console.error("Account type audit failed");
    process.exitCode = 1;
  } finally {
    await client?.$disconnect();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
