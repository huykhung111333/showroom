# Phase 3 - Avatar Evidence

Status: EXTERNAL_PENDING
Updated: 2026-07-18
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch: codex/user-profile-system
- Worktree: C:\Study\showroom-user-profile
- Base commit: 40c15fea
- Relevant commits/diff: 1f80bc4, bf4f61b, 72f856c, 93efed0, 3ec29a16, cb77796
- Implemented tasks: P3.0-P3.5 local implementation and Customer/Staff browser lifecycle complete.

## Changes

- Database/migration: `20260716130000_add_profile_avatar_upload` with locked state/index/TTL contract.
- Backend dependency: `sharp` 0.35.3 declared directly; Apache-2.0; upstream repository `lovell/sharp`.
- Storage: isolated private profile-media provider with local authenticated reads, private-R2 presigned reads fixed at 300 seconds, server-generated staging/final keys, promotion, bounded reads, and fail-closed public-read-only behavior.
- Lifecycle: owner-scoped initiate/upload/complete/delete with 15-minute expiry, idempotent terminal states, image normalization, atomic activation, and durable cleanup queue.
- Frontend: shared Customer/Admin avatar editor with initials fallback, validated preview, replace/delete confirmation, retry states, session-expiry handling, and deterministic Object URL cleanup.
- Cleanup migration: `20260716150000_add_profile_media_cleanup`; retry logs expose cleanup correlation/reason/error code only, never object keys or provider errors.

## Verification

| Command | Exit | Result |
| --- | ---: | --- |
| `node --test test/profileAvatarUploadState.test.js` | 0 | 2 passed |
| `npx prisma validate && npx prisma generate` | 0 | schema valid/client generated |
| migration deploy on isolated PostgreSQL | 0 | avatar migration applied |
| sharp create/WebP runtime smoke | 0 | sharp 0.35.3 loaded and encoded output |
| `npm audit --omit=dev` | 1 | 3 moderate advisories in Prisma CLI dependency path |
| `node --test test/profileMediaStorage.test.js` plus provider/config tests | 0 | 17 passed |
| `node --test test/avatarRoutes.integration.test.js test/avatarImage.test.js test/profileAvatarUploadState.test.js` | 0 | 8 passed |
| `npx prisma migrate deploy && npx prisma generate` on isolated PostgreSQL | 0 | 41 migrations applied; client generated |
| `node --test tests/avatarEditor.test.js tests/profileApi.test.js tests/accountProfile.test.js tests/adminProfile.test.js` | 0 | 13 passed |
| `npm run check:i18n && npm run lint && npm run build` | 0 | passed; only the existing large Three.js chunk warning remains |
| `npx playwright test tests/account-system.e2e.spec.js` | 0 | 2 passed; Customer and Staff upload/replace/delete covered |

## Security and authorization evidence

- Upload state: terminal states cannot restart; illegal transitions covered exhaustively.
- Supply chain: package registry integrity is locked; package build script and Apache-2.0 license reviewed.
- Dependency audit: advisory is `@hono/node-server` through `@prisma/dev`/Prisma tooling. The affected static-file middleware is not imported by the Express runtime or avatar pipeline. Available automatic remediation downgrades Prisma across a breaking major, so it is deferred pending upstream patch/review; no critical/high finding exists.
- Private media rows store safe relative keys rather than public URLs. Signed URLs are produced only at the read boundary and fixed to the five-minute contract.
- Cleanup activation is transactionally queued before old references are removed; failures retain a sanitized error code and bounded exponential retry without invalidating the active avatar.

## Rollback evidence

- Feature flag disabled: `PROFILE_AVATAR_ENABLED` defaults false.
- Data retained: additive upload table; rollback does not drop profile/avatar data.
- Avatar/storage recovery: flags remain false by default; queued cleanup is idempotently retryable with `node scripts/cleanupProfileAvatarUploads.js`.

## Unverified or deferred

- Real private R2 signed GET/upload and provider permissions require staging credentials.
- Real private-R2 upload/read/delete and scheduled cleanup execution remain staging-only checks.
- No local avatar criterion remains unverified; the real private-R2 capability/smoke is external.

## Remaining risk and next allowed task

- Remaining risk: private provider is not end-to-end verified with real R2 credentials; image paths are covered locally with generated hostile/corrupt cases.
- Next task: approved staging provider smoke.
- Human decision required: staging credentials and enablement.
