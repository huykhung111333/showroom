const SEVERITIES = new Set(["info", "low", "moderate", "high", "critical"]);
const AUDIT_SCOPES = new Set(["production", "development"]);
const DISPOSITIONS = new Set([
  "remediate",
  "temporary-exception",
  "monitor",
  "dev-only-reported",
]);

export function validateDependencyAuditPolicy(
  policy,
  { today = new Date() } = {},
) {
  const errors = [];
  if (!policy || typeof policy !== "object") {
    return ["policy must be an object"];
  }
  if (policy.schemaVersion !== 1) {
    errors.push("schemaVersion must be 1");
  }
  if (!isDateOnly(policy.reviewedOn)) {
    errors.push("reviewedOn must use YYYY-MM-DD");
  }
  if (!Array.isArray(policy.findings) || policy.findings.length === 0) {
    errors.push("findings must be a non-empty array");
    return errors;
  }

  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  const identities = new Set();

  for (const [index, finding] of policy.findings.entries()) {
    const label = `findings[${index}]`;
    const identity = `${finding.workspace}/${finding.package}`;
    if (identities.has(identity)) {
      errors.push(`${label} duplicates ${identity}`);
    }
    identities.add(identity);

    for (const key of ["workspace", "package", "reachability", "owner", "rationale"]) {
      if (!isNonEmptyString(finding[key])) {
        errors.push(`${label}.${key} is required`);
      }
    }
    if (!SEVERITIES.has(finding.severity)) {
      errors.push(`${label}.severity is invalid`);
    }
    if (!AUDIT_SCOPES.has(finding.auditScope)) {
      errors.push(`${label}.auditScope is invalid`);
    }
    if (!DISPOSITIONS.has(finding.disposition)) {
      errors.push(`${label}.disposition is invalid`);
    }

    if (
      finding.auditScope === "production" &&
      ["high", "critical"].includes(finding.severity) &&
      !["remediate", "temporary-exception"].includes(finding.disposition)
    ) {
      errors.push(
        `${label} production ${finding.severity} must be remediated or temporarily excepted`,
      );
    }
    if (
      finding.auditScope === "development" &&
      finding.disposition !== "dev-only-reported"
    ) {
      errors.push(`${label} development finding must be reported as dev-only`);
    }
    if (finding.disposition === "remediate" && !isNonEmptyString(finding.trackingTask)) {
      errors.push(`${label}.trackingTask is required for remediation`);
    }
    if (finding.disposition === "temporary-exception") {
      if (!isNonEmptyString(finding.owner)) {
        errors.push(`${label}.owner is required for temporary exception`);
      }
      if (!isNonEmptyString(finding.mitigation)) {
        errors.push(`${label}.mitigation is required for temporary exception`);
      }
      if (!isDateOnly(finding.expiresOn)) {
        errors.push(`${label}.expiresOn must use YYYY-MM-DD`);
      } else if (Date.parse(`${finding.expiresOn}T00:00:00Z`) < todayUtc) {
        errors.push(`${label} temporary exception expired on ${finding.expiresOn}`);
      }
    }
  }

  return errors;
}

export function evaluateDependencyAuditReports(
  reports,
  policy,
  { today = new Date() } = {},
) {
  const errors = validateDependencyAuditPolicy(policy, { today });
  const production = [];
  const development = [];
  const policyByIdentity = new Map(
    (policy.findings ?? []).map((finding) => [
      findingIdentity(finding.workspace, finding.package),
      finding,
    ]),
  );
  const liveIdentities = new Set();

  for (const report of reports) {
    const productionVulnerabilities =
      report.production?.vulnerabilities ?? {};
    const fullVulnerabilities = report.full?.vulnerabilities ?? {};
    const packageNames = new Set([
      ...Object.keys(productionVulnerabilities),
      ...Object.keys(fullVulnerabilities),
    ]);

    for (const packageName of [...packageNames].sort()) {
      const productionEntry = productionVulnerabilities[packageName];
      const fullEntry = fullVulnerabilities[packageName];
      const auditScope = productionEntry ? "production" : "development";
      const severity = (productionEntry ?? fullEntry)?.severity;
      const identity = findingIdentity(report.workspace, packageName);
      const finding = policyByIdentity.get(identity);
      const observed = {
        workspace: report.workspace,
        package: packageName,
        severity,
        auditScope,
        disposition: finding?.disposition ?? "unclassified",
        owner: finding?.owner ?? null,
        expiresOn: finding?.expiresOn ?? null,
      };
      (auditScope === "production" ? production : development).push(observed);
      liveIdentities.add(identity);

      if (!finding) {
        errors.push(`${identity} is an unclassified ${auditScope} ${severity} finding`);
        continue;
      }
      if (finding.auditScope !== auditScope) {
        errors.push(
          `${identity} scope changed from ${finding.auditScope} to ${auditScope}`,
        );
      }
      if (finding.severity !== severity) {
        errors.push(
          `${identity} severity changed from ${finding.severity} to ${severity}`,
        );
      }
      if (
        auditScope === "production" &&
        ["high", "critical"].includes(severity) &&
        finding.disposition !== "temporary-exception"
      ) {
        errors.push(
          `${identity} production ${severity} remains unapproved (${finding.disposition})`,
        );
      }
    }
  }

  for (const finding of policy.findings ?? []) {
    const identity = findingIdentity(finding.workspace, finding.package);
    if (!liveIdentities.has(identity)) {
      errors.push(`${identity} is stale in dependency audit policy`);
    }
  }

  return {
    errors,
    production: sortObserved(production),
    development: sortObserved(development),
  };
}

function findingIdentity(workspace, packageName) {
  return `${workspace}/${packageName}`;
}

function sortObserved(findings) {
  return findings.sort(
    (left, right) =>
      left.workspace.localeCompare(right.workspace) ||
      left.package.localeCompare(right.package),
  );
}

function isDateOnly(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  );
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}
