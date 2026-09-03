import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  evaluateDependencyAuditReports,
  validateDependencyAuditPolicy,
} from "./dependencyAuditPolicy.js";

const policy = JSON.parse(
  await readFile(new URL("../dependency-audit-policy.json", import.meta.url), "utf8"),
);
const fixture = JSON.parse(
  await readFile(
    new URL("./fixtures/dependency-audit-reports.json", import.meta.url),
    "utf8",
  ),
);
const rootPackage = JSON.parse(
  await readFile(new URL("../../package.json", import.meta.url), "utf8"),
);
const releaseVerifySource = await readFile(
  new URL("../release-verify.js", import.meta.url),
  "utf8",
);

test("tracked dependency policy accepts the reviewed Prisma CLI inventory", () => {
  assert.deepEqual(validateDependencyAuditPolicy(policy), []);
  assert.deepEqual(
    policy.findings.map(({ package: packageName }) => packageName).sort(),
    ["@prisma/config", "deepmerge-ts", "prisma"],
  );
});

test("temporary exceptions require an owner, mitigation, and future expiry", () => {
  const invalid = structuredClone(fixture.policy);
  const exception = invalid.findings.find(
    ({ disposition }) => disposition === "temporary-exception",
  );
  assert.ok(exception, "fixture policy must exercise temporary exceptions");
  exception.owner = "";
  exception.mitigation = "";
  exception.expiresOn = "2020-01-01";

  const errors = validateDependencyAuditPolicy(invalid, {
    today: new Date("2026-07-25T00:00:00Z"),
  });
  assert.ok(errors.some((error) => error.includes("owner")));
  assert.ok(errors.some((error) => error.includes("mitigation")));
  assert.ok(errors.some((error) => error.includes("expired")));
});

test("production high and critical findings cannot be silently monitored", () => {
  const invalid = structuredClone(fixture.policy);
  const finding = invalid.findings.find(
    ({ auditScope, severity }) =>
      auditScope === "production" && ["high", "critical"].includes(severity),
  );
  assert.ok(finding, "fixture policy must contain a production high finding");
  finding.disposition = "monitor";

  assert.ok(
    validateDependencyAuditPolicy(invalid).some((error) =>
      error.includes("must be remediated or temporarily excepted"),
    ),
  );
});

test("audit evaluation permits an unexpired runtime exception and reports dev-only findings", () => {
  const result = evaluateDependencyAuditReports(
    fixture.reports,
    fixture.policy,
    { today: new Date("2026-07-25T00:00:00Z") },
  );

  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.production.map(({ package: packageName }) => packageName),
    ["runtime-package"],
  );
  assert.deepEqual(
    result.development.map(({ package: packageName }) => packageName),
    ["build-package"],
  );
});

test("audit evaluation fails a new unclassified production high", () => {
  const reports = structuredClone(fixture.reports);
  reports[0].production.vulnerabilities["new-runtime-package"] = {
    severity: "high",
  };
  reports[0].full.vulnerabilities["new-runtime-package"] = {
    severity: "high",
  };

  assert.ok(
    evaluateDependencyAuditReports(reports, fixture.policy).errors.some(
      (error) =>
        error.includes("new-runtime-package") && error.includes("unclassified"),
    ),
  );
});

test("audit evaluation fails a production high still assigned to remediation", () => {
  const policyWithRemediation = structuredClone(fixture.policy);
  const runtimeFinding = policyWithRemediation.findings.find(
    ({ package: packageName }) => packageName === "runtime-package",
  );
  runtimeFinding.disposition = "remediate";
  runtimeFinding.trackingTask = "SEC-TEST";
  delete runtimeFinding.mitigation;
  delete runtimeFinding.expiresOn;

  assert.ok(
    evaluateDependencyAuditReports(
      fixture.reports,
      policyWithRemediation,
    ).errors.some((error) => error.includes("remains unapproved")),
  );
});

test("an exception cannot waive a different advisory on the same package", () => {
  const reports = structuredClone(fixture.reports);
  for (const report of [reports[0].production, reports[0].full]) {
    report.vulnerabilities["runtime-package"].via.push({ source: 9999, title: "new advisory" });
  }
  assert.ok(
    evaluateDependencyAuditReports(reports, fixture.policy).errors.some(
      (error) => error.includes("advisory identity") && error.includes("runtime-package"),
    ),
  );
});

test("an exception cannot waive a changed affected range", () => {
  const reports = structuredClone(fixture.reports);
  reports[0].production.vulnerabilities["runtime-package"].range = "<4.0.0";
  reports[0].full.vulnerabilities["runtime-package"].range = "<4.0.0";
  assert.ok(
    evaluateDependencyAuditReports(reports, fixture.policy).errors.some(
      (error) => error.includes("affected range") && error.includes("runtime-package"),
    ),
  );
});

test("the root release gate invokes the dependency audit command", () => {
  assert.equal(
    rootPackage.scripts["security:audit"],
    "node scripts/verify-dependency-audits.js",
  );
  assert.match(
    releaseVerifySource,
    /\["dependency audits", \(\) => run\("npm", \["run", "security:audit"\]\)\]/,
  );
});
