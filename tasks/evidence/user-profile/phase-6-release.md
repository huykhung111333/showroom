# Phase 6 - Release Evidence

Status: EXTERNAL_PENDING
Updated: 2026-07-18
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch/worktree/base: `codex/user-profile-system`; `C:\Study\showroom-user-profile`; `40c15fea`.
- Relevant commits: 756d4bdd, 9e94833b, 9e1cbc3a, 92db6c86, a29e1d13, c7ac5788.
- Implemented tasks: all local P6 implementation, documentation, smoke tooling and gates; approved staging execution/rollout pending.

## Verification

| Command | Exit | Result |
| --- | ---: | --- |
| `cd backend && npm test` | 0 | 507 passed; 41 migrations |
| `cd frontend && npm run test:unit` | 0 | 729 passed |
| frontend lint / i18n / build / bundle | 0 | pass; 7 namespaces; 68 chunks under 600 KB gzip |
| `cd frontend && npm run test:e2e:ci` | 0 | 60 passed in isolated browser database |
| `cd workers/asset-proxy && npm test` | 0 | 12 passed |
| frontend and Worker `npm audit` | 0 | 0 vulnerabilities |
| backend `npm audit --omit=dev` | 1 | 3 moderate entries in one Prisma CLI tooling chain; 0 high/critical |
| `npm run release:verify` | 0 | complete release verification passed; disposable database dropped |

## Security, dependency, and rollback evidence

- Backend advisory chain is Prisma CLI → `@prisma/dev` → vulnerable `@hono/node-server` static middleware. Express production and the account/avatar request paths do not import or execute it. Automatic remediation proposes a breaking Prisma major downgrade; defer to upstream-compatible update. Owner: backend dependency maintenance; review by 2026-08-18.
- Five flags default false and disable routes/navigation independently without destructive rollback. Migrations are additive; avatar cleanup is idempotent.
- Secret scan/repository review uses placeholders only. No provider dashboard, staging data, deployment, push, or external write was performed.

## External-only remaining work

- Run read-only private-R2 capability verification against the configured staging target.
- With explicit staging authorization and credentials, run `npm run staging:account` and record real CUSTOMER/STAFF cookie/CSRF results.
- Obtain human rollout approval. These are intentionally not represented as locally passed.
