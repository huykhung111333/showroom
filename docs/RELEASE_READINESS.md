# R3 Release Readiness

Last audited: 2026-06-13

## Verified In Repository

- Phase 1: health dependency checks, request IDs, Sentry redaction, monitoring
  and credential/backup runbooks.
- Phase 2: backend/Worker/frontend/E2E CI coverage, read-only smoke test, and
  scheduled health workflow.
- Phase 3: guarded R2 direct upload lifecycle, replacement/rollback UI,
  validation, and orphan cleanup tooling.
- Phase 4: frontend Asset timing observation, bundle chunk configuration, and
  version-aware Worker cache policy.
- Phase 5: AuditEvent migration, mutation audit allowlist, authenticated query
  API, read-only Admin page, tests, and operational documentation.
- Phase 6: root release gate, clean/baseline migration verifier, staging-only
  write lifecycle guardrails, restore confirmation/integrity checks, production
  rollout runbook, and operator checklist.

## Release Gate

Run from repository root:

```powershell
npm run release:verify
```

It fails fast on tracked/changed credential-like files, high-confidence secret
patterns, `git diff --check`, Prisma validation/generation, clean/baseline
migration verification, backend/Worker tests, frontend lint/build, and
Playwright CI smoke tests. It refuses a non-local `DATABASE_URL`.

## External Blockers

The following cannot be marked complete from repository state:

- staging backend/Worker URLs and staging Admin credential
- approved staging write-smoke execution evidence
- a backup/restore drill because PostgreSQL client tools must be installed and
  a disposable target database authorized
- production environment-variable verification in provider dashboards
- alert recipients/rules in Render, Sentry, Cloudflare, and uptime monitoring
- named production approval, rollback owner, and change window

See `docs/STAGING_VALIDATION.md`, `docs/RELEASE_CHECKLIST.md`, and
`docs/PRODUCTION_ROLLOUT.md`.
