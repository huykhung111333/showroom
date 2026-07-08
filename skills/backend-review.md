# Backend Review Skill

Use this when reviewing changes under `backend/`, root automation scripts, API
contracts, Prisma schema/migrations, validation, lifecycle services, uploads,
or audit behavior.

## Required Context

Read:

- `docs/02_ARCHITECTURE.md`
- `docs/03_CURRENT_STATE.md`
- `docs/05_DECISIONS.md`
- `docs/06_DEPLOYMENT.md` for env/deploy/script changes
- `skills/security-review.md` for auth, upload, storage, or secret handling

## Review Checklist

API and validation:

- Public and Admin routes preserve documented behavior.
- Zod schemas validate untrusted input at boundaries and reject unknown fields.
- List endpoints remain bounded and paginated.
- Public serializers resolve asset URLs through the active storage provider.
- Error bodies include safe messages and request IDs.

Auth and rate limits:

- Non-test Admin access requires a valid session cookie; unsafe methods require
  CSRF.
- `x-admin-api-key` remains test-only and is not expanded.
- `POST /api/admin/auth/login` does not leak credential distinction.
- Rate limits remain active outside `NODE_ENV=test`.

Database:

- Prisma migrations are additive or explicitly justified.
- Data migrations preserve rollback compatibility where documented.
- Legacy `modelUrl` and `hdrUrl` columns are not removed without a new decision.
- Transactions protect multi-record lifecycle changes.
- Publish/default rules are enforced server-side, not only in the UI.

Storage and uploads:

- Asset keys remain safe relative paths.
- Upload keys start with an allowed public/upload prefix documented in
  `docs/02_ARCHITECTURE.md`.
- R2 credentials remain backend-only.
- Direct upload completion validates actual object metadata/header before READY.
- Staged object cleanup and idempotent retry behavior are preserved.

Audit:

- Important Admin mutations remain covered by the audit allowlist.
- Audit metadata is sanitized and bounded.
- Audit failures do not change mutation responses.

Verification:

```powershell
cd backend
npm test
npx prisma validate
```

For root script or release-gate changes:

```powershell
npm run release:verify
```

## Output

Prioritize data loss, auth bypass, broken lifecycle, migration, and storage
risks. Give concrete fixes. Mention tests that should be added or updated.
