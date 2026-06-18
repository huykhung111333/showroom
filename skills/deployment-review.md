# Deployment Review Skill

Use this for changes to deployment docs, CI, GitHub Actions, Vercel/Render/R2
configuration, smoke scripts, release verification, environment variables,
backup/restore procedures, or Worker deployment.

## Required Context

Read:

- `docs/06_DEPLOYMENT.md`
- `docs/07_KNOWN_ISSUES.md`
- `docs/03_CURRENT_STATE.md`
- `skills/security-review.md`

## Review Checklist

Environments:

- Local/test commands cannot target production by accident.
- Production/staging writes require explicit operator approval.
- Secrets are referenced only as placeholders.
- Browser-visible variables are restricted to `VITE_*` and never include
  credentials, hashes, JWT secrets, or R2 secrets.

CI/release:

- `npm run release:verify` remains the root gate.
- Backend, frontend, Worker, unit, lint, build, e2e, and bundle-size checks are
  represented where relevant.
- Fixed-port assumptions are avoided or handled.
- GitHub Actions do not leak secrets in logs.

Deployment:

- Migrations run before code relies on new fields.
- Rollback instructions prefer application rollback over database restore.
- R2 switch/checklist covers Worker binding, allowed prefixes, CORS, lifecycle,
  and pilot verification.
- Smoke scripts use `ADMIN_USERNAME`/`ADMIN_PASSWORD` JWT flow, not runtime API
  keys.

Operations:

- Backup and restore steps clearly identify destructive operations.
- Monitoring/alerts and request IDs are preserved.
- Asset deletion/replacement is treated as production-destructive unless
  approved and verified.

Verification:

```powershell
npm run release:verify
```

When Worker changed:

```powershell
cd workers/asset-proxy
npm test
```

When scripts changed:

```powershell
node --check scripts/<script>.js
```

## Output

Lead with anything that could deploy broken code, mutate production data,
expose secrets, or prevent rollback. Include exact command or checklist fixes.

