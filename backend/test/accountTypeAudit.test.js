import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUDIT_FINDING_CODES,
  auditExistingAccountRoles,
  classifyAccountRoleAmbiguities,
} from "../scripts/auditAccountTypes.js";

test("classifies every invalid effective-role combination with stable non-secret user ids", () => {
  const report = classifyAccountRoleAmbiguities([
    { id: "valid-system", systemRoles: [{ role: "SYSTEM_ADMIN" }], memberships: [] },
    {
      id: "valid-org",
      systemRoles: [],
      memberships: [{ role: "ORG_EDITOR", status: "ACTIVE", organization: { status: "ACTIVE" } }],
    },
    { id: "roleless", systemRoles: [], memberships: [] },
    {
      id: "multi-system",
      systemRoles: [{ role: "SYSTEM_ADMIN" }, { role: "SYSTEM_EDITOR" }],
      memberships: [],
    },
    {
      id: "multi-org",
      systemRoles: [],
      memberships: [
        { role: "ORG_ADMIN", status: "ACTIVE", organization: { status: "ACTIVE" } },
        { role: "ORG_VIEWER", status: "ACTIVE", organization: { status: "ACTIVE" } },
      ],
    },
    {
      id: "mixed",
      systemRoles: [{ role: "SYSTEM_EDITOR" }],
      memberships: [{ role: "ORG_EDITOR", status: "ACTIVE", organization: { status: "ACTIVE" } }],
    },
  ]);

  assert.equal(report.totalUsersScanned, 6);
  assert.equal(report.ambiguousUserCount, 4);
  assert.deepEqual(
    report.findings.map(({ requiredResolution: _requiredResolution, ...finding }) => finding),
    [
      { code: AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE, count: 1, userIds: ["roleless"] },
      { code: AUDIT_FINDING_CODES.MULTIPLE_SYSTEM_ROLES, count: 1, userIds: ["multi-system"] },
      { code: AUDIT_FINDING_CODES.MULTIPLE_ACTIVE_ORG_MEMBERSHIPS, count: 1, userIds: ["multi-org"] },
      { code: AUDIT_FINDING_CODES.MIXED_SYSTEM_AND_ORG_ROLES, count: 1, userIds: ["mixed"] },
    ],
  );
  for (const finding of report.findings) {
    assert.match(finding.requiredResolution, /^Human must /);
  }
});

test("disabled memberships do not count as effective roles", () => {
  const report = classifyAccountRoleAmbiguities([
    {
      id: "disabled-only",
      systemRoles: [],
      memberships: [{ role: "ORG_ADMIN", status: "DISABLED", organization: { status: "ACTIVE" } }],
    },
    {
      id: "disabled-org",
      systemRoles: [],
      memberships: [{ role: "ORG_ADMIN", status: "ACTIVE", organization: { status: "DISABLED" } }],
    },
  ]);

  assert.deepEqual(
    (({ requiredResolution: _requiredResolution, ...finding }) => finding)(
      report.findings.find((finding) => finding.code === AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE),
    ),
    { code: AUDIT_FINDING_CODES.NO_EFFECTIVE_ROLE, count: 2, userIds: ["disabled-only", "disabled-org"] },
  );
});

test("audit uses a read-only projection, emits no PII, and returns nonzero for ambiguity", async () => {
  let query;
  const writes = [];
  const client = {
    user: {
      async findMany(args) {
        query = args;
        return [{ id: "user-2", systemRoles: [], memberships: [], email: "must-not-leak@example.com" }];
      },
    },
  };

  const result = await auditExistingAccountRoles(client, { write: (line) => writes.push(line) });

  assert.deepEqual(query, {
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
  assert.equal(result.exitCode, 2);
  assert.equal(writes.length, 1);
  assert.doesNotMatch(writes[0], /must-not-leak|example\.com/i);
  assert.match(writes[0], /user-2/);
});

test("clean audit returns zero", async () => {
  const client = {
    user: {
      findMany: async () => [{ id: "staff-1", systemRoles: [{ role: "SYSTEM_ADMIN" }], memberships: [] }],
    },
  };

  const result = await auditExistingAccountRoles(client, { write: () => {} });
  assert.equal(result.exitCode, 0);
  assert.equal(result.report.ambiguousUserCount, 0);
});
