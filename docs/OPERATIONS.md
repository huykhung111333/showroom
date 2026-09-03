# Operations

Repository configuration is intent, not proof of provider state. Verify every
dashboard, secret, domain, database, bucket, and backup before external work.

## Local development

Prerequisites: Node.js, npm, PostgreSQL, and Chromium for Playwright/preview work.

```powershell
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate:deploy
npm run seed
npm run dev

cd ../frontend
npm install
npm run dev

cd ../workers/asset-proxy
npm install
npm test
npm run dev
```

Generate the initial Admin hash with
`backend/scripts/generateAdminCredentials.js`; never store a plaintext password
or a real credential in Git.

`local-storages-for-dev/` is an ignored local drop zone. Put unclassified files
in `00-inbox/`, then separate deterministic test fixtures, licensed branding,
UX references, production candidates, license/source records, and rejected
assets. Record source/license, scale/orientation, file sizes, intended safe R2
key, approval status, and known problems before upload or use. Database records
must never point directly at these local files.

## Environment contract

Authoritative examples are `backend/.env.example` and `frontend/.env.example`.
Important groups:

- Database/runtime: `DATABASE_URL`, `PORT`, `NODE_ENV`, `TRUST_PROXY`,
  `CORS_ORIGIN`.
- Initial STAFF seed: `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`.
- Session: `SESSION_COOKIE_*`, `CSRF_COOKIE_NAME`. The current same-origin VPS
  deployment uses Secure, `SameSite=Lax` cookies. A future cross-site frontend/
  API deployment requires `SESSION_COOKIE_SAMESITE=none` and Secure cookies.
- Storage: `STORAGE_PROVIDER`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`,
  `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BASE_URL`.
- Asset limits and preview: `ASSET_MAX_*`, `PREVIEW_TOKEN_TTL_DAYS`,
  `PREVIEW_WORKER_*`, `PREVIEW_RENDER_TIMEOUT_MS`, `PREVIEW_STORAGE_ORIGIN`.
- Account rollout: `CUSTOMER_REGISTRATION_ENABLED`,
  `CUSTOMER_GOOGLE_AUTH_ENABLED`, `CUSTOMER_COMMUNITY_ENABLED`,
  `ACCOUNT_PROFILE_ENABLED`, `PROFILE_AVATAR_ENABLED`, `ACCOUNT_LIBRARY_ENABLED`,
  `ACCOUNT_HISTORY_ENABLED`; all default false. Community uses bounded
  `COMMUNITY_CREATE_PER_HOUR_USER`, `COMMUNITY_CREATE_PER_HOUR_IP`,
  `COMMUNITY_UPDATE_PER_HOUR_USER`, `COMMUNITY_REPORT_PER_HOUR_USER`, and
  `COMMUNITY_REPORT_PER_HOUR_IP` limits. Keep it disabled until the
  application-level verification-email flow and the Customer/Admin operational
  UI are proven.
- Google Customer sign-in: when `CUSTOMER_GOOGLE_AUTH_ENABLED=true`, set the
  server-only `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, exact
  `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_OAUTH_COOKIE_SECRET` and a distinct
  `GOOGLE_IDENTITY_TOMBSTONE_SECRET` and key version. Keep all secrets only in
  the deployment secret store. For a tombstone-key rotation, configure the
  previous secret/key version too and retain it for at least 90 days. Use
  separate OAuth web clients for `localhost` and production; do not add a
  browser JavaScript origin for this server-side code flow. Limit public OAuth
  starts with `GOOGLE_OAUTH_START_PER_MINUTE_IP` (default 20).
- Email verification/reset (ACC-002, ACC-003): `EMAIL_PROVIDER` (`log` —
  prints the link to stdout, delivers nothing real; or `resend` — real
  delivery via `RESEND_API_KEY` + optional `RESEND_FROM_EMAIL`, see below),
  `EMAIL_VERIFICATION_TOKEN_TTL_MS`, `PASSWORD_RESET_TOKEN_TTL_MS`,
  `FRONTEND_BASE_URL` (must be the deployed frontend origin — used to build
  the emailed links; **was unset on production until 2026-07-26**, so every
  emailed link pointed at `http://localhost:5173` — fixed alongside the
  Resend rollout below).
- Monitoring: `SENTRY_*`, `VITE_SENTRY_*`, `LOG_LEVEL`.

## Health and release

- `GET /api/live`: process liveness; no external dependency.
- `GET /api/ready`: database readiness; storage degradation does not remove the
  process from service.
- `GET /api/health`: operator detail including dependencies; do not use it as a
  liveness restart trigger.

Production is the same-origin VPS deployment at `https://vuherastudio.cloud`.
The API, frontend and PostgreSQL are deployed with the production Compose
release under `/opt/vuhera`; public R2 reads remain served through the
Cloudflare Worker. The GitHub Production Health Check probes this origin's
`/api/health` and `/`, plus the Worker's `/healthz`. Verify the deployed release
tag, health response and feature flags after every production deployment.

### Release notes

The additive migration `20260829090000_add_release_notes` creates release-note
and image-reference tables. Run Prisma migration preflight and deployment as a
separate, verified VPS release step before serving code that requires them. Roll
back application code independently if needed; do not drop release-note tables
or rewrite published-note history. Public notes are served through
`GET /api/release-notes` with `Cache-Control: no-store` so a newly published
note is discoverable on the next home-page visit.

After deployment, verify the headers served by the VPS frontend include CSP
`frame-ancestors 'none'`, `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, and the deny-by-default sensitive capability
`Permissions-Policy`. Do not weaken these headers to accommodate a provider
toolbar or preview script.

disposable database, checks tracked-file/secret safety, two dependency
vulnerability gates, schema/migrations, backend and Worker tests, frontend
unit/i18n/lint/build/bundle, and Playwright. It verifies code; it does not
deploy.

The frontend bundle gate reads Vite's production manifest and fails if the
public catalog static graph reaches Three/R3F/Drei, if either viewer loses its
direct lazy boundary, or if Product and Showroom viewers collapse into one
chunk. It also sums each unique JavaScript asset in the initial public static
graph and enforces the approved 250 KiB gzip budget; an increase requires new
measurements and explicit approval. The manifest contract follows Vite's
documented `imports` versus `dynamicImports` fields:
https://vite.dev/guide/backend-integration.html#using-vite-manifest.

## Dependency vulnerability gate (SEC-003, SEC-004)

`npm run security:audit` (`scripts/verify-dependency-audits.js`) is the single
canonical dependency gate used by `release:verify`. It evaluates
`scripts/dependency-audit-policy.json`, the machine-readable reachability
inventory for backend, frontend, and asset Worker npm advisories. It re-runs
both tracked source commands
(`npm audit --omit=dev --json` and `npm audit --json`) in every workspace.
Runtime high/critical findings must carry a temporary exception with owner,
mitigation, and unexpired date; unclassified, stale, or still-pending
remediation entries fail closed. Development-only findings remain separately
reported. Policy matches the exact npm advisory ID set and affected range for
each workspace/package; a new advisory on an excepted package is not inherited
by the old exception.

As reviewed on 2026-09-03, the only production findings are the temporary
Prisma CLI-path exceptions recorded in the policy; the only development finding
is frontend's transitive `browserslist`, reported separately because it is not
packaged into a deployed artifact. Frontend's transitive `nanoid` is patched at
`3.3.18`. An empty `findings` array remains an explicitly valid policy state.
The obsolete package-level `security-exceptions.json` and
`scripts/audit-gate.js` were removed so a stale package name cannot silently
waive a future advisory.

The backend pins every transitive Sharp edge to the direct patched Sharp line
through npm's documented `$sharp` override reference:
https://docs.npmjs.com/files/package.json/#overrides. Do not remove that
override until `ndarray-pixels` declares a non-vulnerable compatible range.
After any GLTF/image dependency change, run the dependency-tree assertion and
the embedded PNG/JPEG GLB corpus in `backend/test/gltfDependencySecurity.test.js`.

## Backup/restore drill (O2) — completed 2026-07-26

Release owner granted infrastructure approval to run this against real
production (read-only dump; restore target was a disposable local database,
never production). This environment has no `pg_dump`/`psql` installed
(`backend/scripts/backup-db.sh`/`verify-restore.sh` need them); ran both via
a disposable `postgres:17` Docker container instead (matching production's
actual server version — an initial attempt with a `postgres:16` client
image failed with a version-mismatch error) rather than installing
PostgreSQL client tools on the host.

1. `pg_dump --no-owner --no-privileges --format=plain` against production →
   721,817-byte SQL dump, SHA-256 checksummed.
2. Created a fresh disposable database (`showroom_restore_drill`) on the
   local dev Postgres instance.
3. Restored the dump into it via `psql` (also in a disposable container,
   reaching the host Postgres via `host.docker.internal`) — clean restore
   (1 cosmetic, harmless error: a `SET transaction_timeout` session
   parameter the older local server doesn't recognize; no schema or data
   statement failed).
4. Reconciled core content record counts between the restored database and
   live production directly: `Product` 24/24, `Showroom` 8/8, `Asset`
   73/73, `User` 1/1, `Organization` 0/0 — exact match across every table
   checked.
5. Cleanup: dropped the disposable database, deleted the dump file and its
   checksum (it held full production data, including `User.passwordHash`,
   so it was not kept beyond verification) and the scratch verification
   script.

## Deployment sequence

1. Review the diff and run `npm run release:verify` on an isolated local DB.
2. Back up the target database and prove restore into a disposable database.
3. Render runs `npm run asset-cleanup:migration-preflight && npm run
   prisma:migrate:deploy` as the API service's `preDeployCommand` before
   starting the new release. A failed preflight or migration must
   fail the deployment and leave the previous release serving traffic.
   `npm start` is schema-read-only; keep migrations additive and backward
   compatible rather than adding migration work back to process startup.
4. Deploy backend, preview worker, asset Worker, then frontend with verified
   environment values and CORS/cookie settings.
5. Probe `/api/live`, `/api/ready`, and `/api/health` separately.
6. Run read-only smoke. Run write smoke only on staging with explicit approval
   and cleanup enabled.
7. Roll out account flags one dependency layer at a time and retain a rollback
   window. Disabling flags hides traffic without deleting additive account data.

`render.yaml`'s `showroom-api` web service runs the read-only asset-cleanup
migration preflight followed by `prisma migrate deploy` as a `preDeployCommand`
— after build, before the new instance receives traffic
(DEP-002). A failed migration fails the deploy and leaves the previous
instance serving; `startCommand` (`node src/server.js`) intentionally does
not also run migrations, so this pre-deploy step is production's only
migration path. `backend/package.json`'s `start` script runs only
`node src/server.js`; neither Render nor a manual `npm start` applies a
migration. Every deployment must run the preflight and migration as a separate
pre-deploy step and verify both before the new process receives traffic.

Repository hosting references currently name Vercel for frontend, Render for API
and preview worker, PostgreSQL, and Cloudflare Worker/R2. Do not infer that those
provider settings match the repository.

Provider facts were re-verified on 2026-08-09 (Render API read-back, plus
production readiness request):

- Vercel project `showroom` is a Vite project rooted at `frontend`, tracks
  production branch `main`, and has the verified production domain
  `showroom-rho-inky.vercel.app`. A live `HEAD /` returned `200` with the
  tracked CSP, `X-Frame-Options: DENY`, HSTS, Referrer-Policy and
  Permissions-Policy headers.
- Render service `showroom-api` tracks `main`, root `backend`, auto-deploys and
  is live on the `free` plan in Singapore. Its read-back settings bind
  `/api/ready` and retain `npm run asset-cleanup:migration-preflight && npm run
  prisma:migrate:deploy`; a live readiness request returned `200`. Render
  documents pre-deploy execution as a paid-service feature, so this retained
  setting is **not an active migration gate while the service remains free**.
  The service remains single-instance/free, so it also lacks the required
  production availability and recovery guarantees.
- Render service `showroom-api-staging` also has `/api/ready` and its readiness
  request returned `200` on 2026-08-09, but remains on the `free` plan and its
  current live deployment is the older `a57aa05` revision. Render did not retain
  a pre-deploy command for this free service. Do not use it as staging evidence
  until it is deployed from the candidate under an independently executed
  migration gate.
- Render PostgreSQL `showroom-postgres` is PostgreSQL 17 in Singapore on the
  `free` plan. Render's current backup contract provides no PITR or logical
  backup export for free instances. The successful manual `pg_dump` restore
  drill below proves recoverability at that point in time, but it is not a
  recurring backup. Until the database is upgraded or an external scheduled
  backup is approved, provider retention is effectively zero.
- The production incident owner and the destination for availability/queue
  alerts are still unset. Do not infer either from repository or provider
  account ownership.
- R2 bucket `showroom-production-assets` allows `GET`, `PUT` and `HEAD` from
  the production Vercel origin plus the documented local origins. Its only
  lifecycle rule aborts incomplete multipart uploads after seven days. The
  public Worker returned the expected cross-origin/range/cache headers for the
  production room GLB.

## Frontend security headers (SEC-001, SEC-002)

`frontend/vercel.json` sets a `Content-Security-Policy` (including
`frame-ancestors 'none'`), `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`
on every route, including `/admin`. Verified locally (2026-07-25): built
`dist/` served with these exact headers via a local static server, driven
with a real browser (chrome-devtools) across `/`, `/products`,
`/products/:id`, `/showrooms`, `/showrooms/:id`, and `/admin` — zero CSP
violations, `frame-ancestors`/`X-Frame-Options` present on every response,
and the admin `noindex` meta tag (moved from an inline `<script>` in
`index.html` into `src/main.jsx` so `script-src` needs no `'unsafe-inline'`)
still injects correctly.

Because Vercel's static `headers` config cannot read environment variables,
`connect-src`/`img-src`/`media-src` hardcode the current production API
(`https://showroom-api-gzdy.onrender.com`) and asset Worker
(`https://showroom-production-assets.huykhug98.workers.dev`) origins.
`connect-src` additionally hardcodes the exact private R2 bucket origin used by
Admin presigned PUT uploads; it is not added to `script-src`, `img-src`, or
`media-src`. **Update `vercel.json` if the API or Worker domain, R2 account, or
R2 bucket changes** — there is no automatic sync. The local verification above
did not exercise real GLB/texture fetches from the Worker domain (no reachable
product data from an unlisted CORS origin); a staging pass after the next real
deploy is the natural place to confirm that path, per SEC-001's
report-only-first guidance if a violation turns up.

The Admin SPA uses the API as the session source of truth: it probes
`GET /api/admin/auth/me` on every Admin boot, then obtains a short-lived CSRF
pair from `GET /api/admin/auth/csrf` immediately before posting credentials.
The API clears both auth cookies when an expired, revoked, or unknown session
token reaches a protected Admin route. Deploy the backend endpoint before the
frontend that consumes it, then smoke-test a fresh login, a stale-cookie login,
and a reload of the resulting session. A valid CUSTOMER session remains intact
and is rejected from Admin with `403`.

Production `connect-src` includes the Sentry global, US, and EU ingest hosts.
`vercel.live` is intentionally absent from `script-src`; disable Vercel
Toolbar/Feedback for production instead of weakening CSP if its injected script
creates console noise.

## Public API projections (API-001, API-002)

`GET /api/showrooms` (list) uses a dedicated card projection
(`showroomCardSelect`/`serializeShowroomCard` in
`backend/src/lib/showroomService.js`): no `placements`, `draft`, or
`publishedConfig`, and a `placementsCount` integer (from a Postgres `_count`
aggregate in the same query, not a per-row lookup) instead of the full
placement array. Response size no longer scales with placement count — a
12-item page stays under 50 KB gzip even when individual showrooms carry
500 placements (verified in
`backend/test/showroomListCardPayload.integration.test.js`, which also
asserts exactly 2 `Showroom` queries — list + count, no N+1 — via
`prisma.$on("query", ...)`). `GET /api/showrooms/:slugOrId` (detail) is
unchanged and still returns the full scene. Frontend `PublicWebsite.jsx`
reads `showroom.placementsCount` instead of `showroom.placements?.length`.

## Health probe reliability (REL-001)

`/api/live`, `/api/ready`, `/api/health` are excluded from the shared
`apiLimiter` (they would otherwise share a rate-limit quota with normal
traffic) and every dependency check inside them races against a
`HEALTH_CHECK_TIMEOUT_MS` deadline (default 2000ms) via `Promise.race`, so a
hung database/storage call returns a bounded 503 instead of hanging the
probe. See `backend/test/healthProbeGate.test.js`.

## Public bundle isolation (PERF-001, PERF-002)

`frontend/vite.config.js` sets `build.manifest: true`. `npm run check:bundle`
(`frontend/scripts/check-bundle.js`) walks that manifest's *static* `imports`
graph (never `dynamicImports`, i.e. never the `lazy()`/`import()` viewer
boundaries) starting from the entry and `src/public/PublicWebsite.jsx`, and
fails if that closure pulls in a `three-vendor`/`ProductViewerExperience`/
`ShowroomV2Viewer` chunk, or exceeds a 250 KB gzip total (in addition to the
existing 600 KB per-chunk limit).

This caught and fixed a real regression while building the check, not just
the check itself: Rollup's default automatic chunk-splitting had merged
`src/account/accountApi.js`, `src/i18n/LanguageSwitcher.jsx`, and
`react-i18next` internals into the same physical chunk as unrelated code that
legitimately needs a `three.js` export — so every public catalog route was
silently pulling in the ~400 KB gzip `three-vendor` chunk before this fix,
even though the lazy-loading source code was already correct. Fixed by
giving `lucide-react`, `react-i18next`, and that small always-shared
app-shell code their own explicit `manualChunks` buckets
(`icon-vendor`/`i18n-vendor`/`shared-shell`), which stopped Rollup from
co-locating them with viewer-only code. Verified two ways: the manifest-based
`check-bundle.js` gate, and a real browser (chrome-devtools) driven against
the built `dist/` confirming zero `three-vendor` network request on `/`,
`/products`, `/products/:id`, `/showrooms`, `/showrooms/:id`.

## Scene identity (QUA-001)

Publish validation rejects missing/duplicate ids for Showroom placements
(`PLACEMENT_MISSING_ID`/`PLACEMENT_DUPLICATE_ID`) and waypoints
(`WAYPOINT_MISSING_ID`/`WAYPOINT_DUPLICATE_ID`) in
`validateShowroomDraftForPublish`/`validateWaypointGraph`
(`backend/src/lib/showroomService.js`) — placement ids are reused verbatim as
the persisted `ShowroomPlacement.id`, and waypoint ids are how
`connectsTo` edges resolve, so a collision is a real correctness bug, not
cosmetic. Product hotspot/tour-step/color/material duplicate-id checks
already existed in `validateProductDraftForPublish`
(`backend/src/lib/productDraftService.js`) before this pass. The editor's
`duplicatePlacement` action already minted a fresh id (regression-tested in
`frontend/tests/showroomEditorStore.test.js`); there is no waypoint
duplicate/clone action, and `createWaypoint` always mints a fresh
`crypto.randomUUID()`.

`npm run scene:identity-audit` (`backend/scripts/auditSceneIdentity.js`) is a
read-only scan of every Showroom/Product draft and published config snapshot
for the same missing/duplicate-id conditions, predating this validation gate
— run it before assuming existing data is clean; repair requires its own
approved, backed-up pass (no direct ad hoc SQL).

## Account recovery and lifecycle (ACC-002, ACC-003, ACC-004)

CUSTOMER registration (`POST /api/account/auth/register`) never mints a
session and always returns the same generic message whether the email was
new or already registered (fixed a pre-existing enumeration leak — the old
handler threw a distinct 409 for a duplicate email). Login is not gated on
email verification. `POST /account/auth/verify-email`,
`/resend-verification`, `/forgot-password`, `/reset-password` use
`AccountToken` rows — random, SHA-256-hashed, single-use, expiring, mirroring
`Session.tokenHash` — and a successful password reset revokes every existing
session. No real email provider is wired in yet (`EMAIL_PROVIDER=log` prints
the link to stdout); see the Environment contract section above.

`GET /api/profile/export` returns the signed-in CUSTOMER's own identity,
profile preferences, favorites, view history, and authored Community
content/status as JSON (never the password
hash or session/token internals). `POST /api/profile/close` requires
re-entering the current password, then: deletes the avatar, favorites, and
view history outright (personal behavioral data with no further use);
anonymizes the `User` row (email freed for reuse, `status: DISABLED`)
instead of removing it; and revokes every session including the one used to
close the account. It also clears every authored Community body and Product
rating and marks that content `DELETED_BY_AUTHOR`; `ContentReport` and
moderation records remain for their normal retention. The `AuditEvent` trail is never touched — its actor
fields are a point-in-time snapshot, not a live reference, so it survives
closure unchanged. Hard-deleting an anonymized/closed `User` row, if ever
required, is a scheduled retention concern (DATA-003/X5), not part of this
immediate-closure action. Closing one account never deletes a Product or
Showroom it referenced (favorites/history only ever reference content the
customer never owned).

Google Customer identity is still default-off. A password Customer starts an
explicit link at `POST /api/profile/google/link` only after confirming the
current password; the callback must retain the exact opaque Customer session.
A Google-only Customer starts closure at `POST /api/profile/google/close`; the
provider callback must carry a fresh `auth_time`, match the linked immutable
subject and the exact original Customer session. Closure explicitly removes raw
provider subjects, writes versioned HMAC tombstones for 90 days, and relies on
the restrictive FK to block any unreviewed hard-delete path. Keep a previous
tombstone secret/key version configured throughout its 90-day rotation window.
Inspect scheduled retention before enabling the capability:

```powershell
cd backend
npm run identity-tombstones:cleanup:dry-run
# only in an approved maintenance run:
npm run identity-tombstones:cleanup
npm run oauth-transactions:cleanup:dry-run
# only in an approved maintenance run:
npm run oauth-transactions:cleanup
```

Avatar completion deliberately preserves the original client-writable staging
object until the later of upload expiry or the capability expiry persisted after
provider signing, plus five minutes. The periodic profile-media queue then
deletes completed staging objects. A process that dies after creating the
server-only final object leaves a fenced `PROCESSING` claim; the watchdog must
win a stale-claim CAS before scheduling cleanup. Final deletion rechecks both
the persisted SHA-256 and absence of a live `UserProfile.avatarKey` reference.
Operators must not delete these keys earlier or substitute an age-only R2
lifecycle rule.
The R2 profile-media adapter intentionally refuses queued deletion because a
GET/checksum followed by DeleteObject is still non-atomic. Queue growth must be
monitored and drained only by the approved presign-freeze maintenance executor;
the local provider continues to process the queue directly.
Keep the production avatar/profile feature flag disabled until that executor,
queue monitoring, and a staging cleanup/rollback rehearsal exist. The reserved
`user-content/avatars/` and `user-content/avatar-uploads/` prefixes must never be
registered as ordinary Asset keys or passed to raw Asset cleanup.

Verified end-to-end with a real browser (chrome-devtools) against a local
dev server: register → check-email → verify → login, and separately
forgot-password → reset → login-with-new-password, and separately
export-download → close-account (wrong password rejected first) →
confirmed the closed session can no longer reach any authenticated account
page. This pass found and fixed two real bugs neither the unit tests nor
`NODE_ENV=test` runs could catch: a React StrictMode double-invoke consuming
a single-use verification token before the real click could use it (fixed
with a `useRef` guard), and `/resend-verification`/`/forgot-password`
reading `req.validatedBody.email` inside their rate limiter's `keyGenerator`
*before* `validateBody()` ran, 500ing every real (non-test) request — masked
in tests because `skip: () => NODE_ENV === "test"` short-circuits before
`keyGenerator` ever executes (fixed by reordering; regression-tested in
`accountRecoveryRateLimitGate.test.js`, which forces
`NODE_ENV=production` like `healthProbeGate.test.js` does).

## Production content inventory (OPS-003)

`npm run content:audit -- --environment <local|staging|production>`
(`backend/scripts/auditProductionContent.js`) is a read-only, dry-run
heuristic classifier (placeholder-looking name/slug, published without a
thumbnail/description/dependency) that labels every PUBLISHED
Product/Showroom `keep`/`rename`/`unpublish`/`remove` for human review.
`--environment production` requires `--allow-production-read`, matching
`tour:migration:audit`'s existing pattern. This only prints a report; a
separate, explicitly-approved cleanup pass (its own dry-run first) is
required before any rename/unpublish/removal — never direct ad hoc SQL.

**Run against real production 2026-07-26** (release owner granted read
access): 24 products + 8 showrooms audited — `keep: 3`, `rename: 0`,
`unpublish: 29`, `remove: 0`. Nearly all `unpublish` candidates are
`[DEMO] ...`-prefixed pilot/demo content flagged `PLACEHOLDER_LOOKING_NAME`,
plus a handful of real-looking Vietnamese-named products
(`giaphong1`/`giaphong2`/`giphong4`) flagged
`PUBLISHED_WITHOUT_THUMBNAIL`/`PUBLISHED_WITHOUT_DESCRIPTION`. Full findings
saved to `docs/production-content-audit-2026-07-26.json`. **This is P1
(read-only audit) only — no repair action was taken.** P2 (the actual
unpublish/rename pass) is a separate, additional decision: these specific
29 candidates need the release owner's own review (particularly the
non-`[DEMO]`-prefixed ones, which may be real pilot content someone
intended to keep) before any of them are touched, per spec §OPS-003's own
"no ad hoc SQL / separate explicitly-approved pass" requirement.

## Service-level objectives (OPS-001) — approved 2026-07-26

Approved by the release owner 2026-07-26 (explicit authorization to close
out remaining Gate 1–3 approval-gated items). Originally proposed as
starting targets (spec §15 item 6); now the closed OPS-001 baseline until
real traffic data justifies revising them.

| SLO | Target | Rationale |
| --- | --- | --- |
| Frontend availability | 99.5% monthly | Vercel-hosted static SPA; matches typical single-region static hosting expectations. |
| API availability | 99.5% monthly | Single Render instance, no documented multi-region failover today. |
| API p95 latency | 500 ms | Generous headroom over typical Postgres-backed CRUD/catalog reads observed locally. |
| 3D viewer load success rate | 98% | Allows for real-world asset/network failures without masking a systemic regression. |
| Preview queue oldest-job age | 10 minutes | Matches `PREVIEW_RENDER_TIMEOUT_MS`-scale expectations for the preview worker. |

Error monitoring now exists (see OPS-002/O3 below); an uptime-monitor
destination for the availability SLOs specifically is still not configured.
These targets have not yet been reviewed against real production traffic —
revisit once enough traffic has accumulated.

## Error monitoring (OPS-002/O3) — live 2026-07-26

Release owner created the Sentry account/org (`nguyen-xuan-huy`) — the one
part of this that required a third-party account signup this environment
could not do on its own — and provided two project DSNs.

- **Backend** (`@sentry/node`, already wired in `backend/src/lib/monitoring.js`
  → `middleware/errors.js`'s error handler, only reports 5xx, `beforeSend`
  redacts auth/cookie/token/secret keys): `SENTRY_DSN` set on both Render
  `showroom-api` (production) and `showroom-api-staging`, with
  `SENTRY_ENVIRONMENT` set to `production`/`staging` respectively so both
  feed the same Sentry project distinguished by tag. Both redeployed
  (`dep-d9iqiqcm0tmc739vf180` / `dep-d9iqiqj231ec739r3tag`, both `live`);
  `/api/health` confirmed `ok` on both afterward.
- **Frontend** (`@sentry/react`, wired in `frontend/src/monitoring.js`):
  `VITE_SENTRY_DSN` set on the Vercel `showroom` project (production +
  preview targets) via a release-owner-provided Vercel token, then
  redeployed (`dpl_FD2yV2V6qQysRuN8XuZ9XMNf5cu6`, confirmed aliased to the
  live `showroom-rho-inky.vercel.app` domain).

Not yet done: no uptime-monitor destination configured (the availability
SLOs above still have no external check). A real 5xx did end up firing
through the pipeline unintentionally during the Resend rollout below (see
that section) — genuine live evidence the capture wiring works — but no one
has actually opened the Sentry dashboard to confirm the event landed there
end-to-end.

## Transactional email (Resend, EMAIL_PROVIDER) — verified 2026-09-03

Production on the VPS uses `EMAIL_PROVIDER=resend` with a dedicated
Sending-access key stored only in `/opt/vuhera/shared/.env.production` and a
verified sender on `vuherastudio.cloud`. Provider credentials and sender
configuration must never enter Git, logs, shell history or diagnostic output.

**Confirmed live (not assumed):** Resend verified the domain's DKIM, SPF and
MX records; a controlled production message was accepted and marked delivered;
and the application registration flow successfully dispatched its verification
email during a controlled test. This proves transport and application dispatch,
not authorization for Customer rollout. Keep
`CUSTOMER_REGISTRATION_ENABLED`, `CUSTOMER_GOOGLE_AUTH_ENABLED`, and
`CUSTOMER_COMMUNITY_ENABLED` false until cookie isolation, OAuth replay and
moderation checks have passed in their approved rollouts.

**Found and fixed a real bug this surfaced:** the first deploy of
`EMAIL_PROVIDER=resend` made every registration on staging return 500 —
`sendVerificationEmail`/`sendPasswordResetEmail`/
`sendAccountAlreadyExistsNotice` were directly `await`ed with no error
handling anywhere in `accountRecoveryService.js`. The `log` adapter never
throws, so this had been latent and invisible the entire time ACC-002/003
only ever ran against it. Fixed: a new `sendEmailBestEffort` wrapper
catches and reports (via a new `captureBackgroundException` in
`monitoring.js`, for failures outside an HTTP request/response cycle)
instead of propagating — matching ACC-002/003's own "respond identically
regardless of eligibility" design, which a crashed request obviously
violated. Regression: `backend/test/accountEmailResilience.integration.test.js`.
Verified live end-to-end on staging after the fix deployed: registering
with an undeliverable address returns the normal 202 (previously 500);
registering with the release owner's real, Resend-verified email
(`huykhug98@gmail.com`) returned 202 and is expected to have actually
delivered — release owner to confirm inbox receipt.

## Device and scene test matrix (OPS-004)

Required release evidence: Chrome and Edge desktop, Safari on a real
supported iOS device, Chrome on a real mid-range Android device, an accepted
integrated-GPU desktop, and 50/200/500-placement scenes including
interrupted asset loading and WebGL context-loss behavior. Chrome-desktop
coverage exists from prior E1/E2 passes and this pass's bundle-isolation
verification; **real iOS and Android device coverage, and a designated
integrated-GPU desktop, require physical device access this environment does
not have** — that evidence must come from the release owner or a device lab
before Gate 2's OPS-004 requirement can be marked closed.

## Product scene lifecycle fault matrix

Automated-emulation evidence for the Product scene lifecycle controller
(`frontend/src/scene-preparation/`, tasks/product-scene-lifecycle-
architecture-plan.md), run against a live dev server + backend, not just
fake-timer unit tests:

- Product Editor: a genuinely never-settling (hung, neither resolved nor
  rejected) model reaches its bounded timeout and offers in-place retry —
  which itself requires a cache-busted retry URL, since THREE.js's
  FileLoader keeps its own per-URL in-flight-request map that a hung
  request leaves stuck forever, with no public API to clear it — and a
  never-settling HDR degrades to Default Studio while the model stays
  interactive. Both in `frontend/tests/productEditor.e2e.spec.js`.
- Product Viewer: rejected (404) model load with in-place retry —
  `frontend/tests/public-routes.smoke.spec.js` ("quick preview model-load
  errors provide a retry action"). The viewer shares the exact same
  lifecycle controller and cache-busting fix as the editor above; a
  dedicated never-settling-in-the-viewer E2E test was attempted and dropped
  (config-shape mismatch in the test itself, not a product bug — see the
  comment in `frontend/tests/showroom.smoke.spec.js` near that test name).
- A->B->A generation switching, retry of the same URL, and late/stale
  callbacks are proven at the reducer/controller level with node:test's fake
  timers (`frontend/tests/scenePreparationState.test.js`,
  `frontend/tests/productSceneLifecycle.test.js`), not re-proven in the
  browser — the browser layer only needs to prove wall-clock timers and
  real Suspense/cache behavior, which the tests above cover.

**Not covered, same constraint as OPS-004 above:** real WebGL context loss
and GPU-specific renderer-compile behavior on physical/integrated GPUs.
`selectProductQualityTier`'s capability probe already calls
`WEBGL_lose_context` on a disposable canvas at startup (unrelated to this
matrix — resource cleanup for a throwaway probe), but there is no dedicated
context-loss-recovery path in the real Canvas, and none is planned by this
project's architecture decisions (A1–A7) — it was never in scope, not an
oversight. If real device evidence surfaces a genuine context-loss recovery
gap, that is new work, not a re-run of this matrix.

## Asset usage projection (DATA-001)

`backend/src/lib/assetUsageProjection.js` maintains a queryable `AssetUsage`
table — one row per `(assetId, refType, refId)` usage fact — built on top of
the reference computation `assetService.js`'s deletion guard already does
(`assetReferenceInclude` relational scan + `buildExtraAssetReferenceMap()`'s
JSON-embedded scan), not a separate notion of "usage". It covers Product,
Showroom, ShowroomTemplate, and Environment references, across both draft
and published snapshots.

**Asset deletion safety is unchanged by this**: `assertAssetCanBeDeleted`
still runs the always-fresh live scan directly — it does not read from
`AssetUsage`. The projection exists to make usage queryable without a full
draft/published scan and to give reconciliation something durable to
compare against; switching deletion-blocking itself to read from the
projection is a deliberately separate, later "guarded rollout" step, not
done here.

```powershell
cd backend
npm run asset-usage:backfill
npm run asset-usage:backfill -- --apply
npm run asset-usage:reconcile
npm run asset-usage:reconcile -- --repair
```

`backfill` is idempotent (upsert-style via a `(assetId, refType, refId)`
unique constraint with `skipDuplicates`) and dry-run by default.
`reconcile` is read-only by default — it reports `missing` (a live
reference with no projection row) and `stale` (a projection row whose
reference no longer exists) — and only mutates with `--repair`. Both
require `--environment local|staging|production` explicitly, and remote/
production mutation needs `--allow-remote-apply`/`--allow-production-write`
(mirrors `backfillAssetPurposeTags.js`'s gate).

A local backfill+reconcile pass (2026-07-26) found and fixed a real
pre-existing gap: `buildExtraAssetReferenceMap()`'s JSON-embedded
`assetId` references (gallery items, draft thumbnails) were never checked
against live `Asset` rows anywhere in the codebase — harmless for the
existing deletion guard (it only ever looks up an id that already exists),
but fatal for a table with a real foreign key. `computeAssetUsageRows`
now drops any reference whose `assetId` doesn't resolve to a live `Asset`
row before returning. Local dev DB backfilled clean: 748 usage rows,
reconciliation confirms 0 missing / 0 stale.

## Asset and preview operations

New Admin uploads use `POST /api/admin/uploads/sessions`. The browser keeps only
the idempotency key/session ID in session storage (never a signed URL or admin
credential), PUTs to the exact session staging key, then calls the session
complete endpoint. An Asset is created only after validation and promotion.
Deploy migration `20260804123000_add_asset_upload_sessions` and the backend
before deploying the frontend that calls this endpoint. The old
`POST /api/admin/uploads` path remains available only for retrying an existing
INVALID/MISSING upload Asset during the additive migration.

The Admin “Validate all” action creates or resumes an `AssetValidationRun` and
processes at most 50 snapshot members per request. Continue with the returned
`runId` until `complete=true`; cumulative `processed/succeeded/failed/remaining`
are durable DB counts, not page-local estimates. Migration
`20260804110000_add_asset_validation_runs` must be applied first.

```powershell
cd backend
npm run preview:worker
$env:PREVIEW_WORKER_ONCE='1'; npm run preview:worker
npm run preview:backfill
npm run preview:audit
npm run preview:cleanup:dry-run
npm run preview:cleanup
```

`preview:audit` is read-only. `preview:cleanup` deletes orphan output assets and
protects output assets referenced by Product, Showroom, or ShowroomTemplate
thumbnails. Run `preview:cleanup:dry-run` first and preserve its JSON candidate
list for comparison with the approved apply run.

The local 2026-07-19 cleanup removed 11 invalid READY jobs, 11 linked preview
assets, and 3 orphan preview assets. Follow-up local audit returned zero findings.
Production was neither audited nor mutated.

Before enabling strict scene-identity validation for existing production
content, run the read-only snapshot audit:

```powershell
cd backend
npm run scene:identity-audit -- --environment production --allow-production-read
```

The command reads Product/Showroom draft and published snapshots, emits only
resource IDs plus issue codes/fields, performs no repair, and exits `2` when it
finds missing or duplicate scene IDs. Archive the report as deployment evidence
outside the repository, review every affected snapshot, and authorize any
repair as a separate operation.

Before a lighting rollout, run the read-only showroom lighting audit:

```powershell
cd backend
npm run showroom:lighting-audit

# Production requires explicit read-only acknowledgement:
$env:TARGET_ENVIRONMENT="production"
npm run showroom:lighting-audit -- --confirm-production-read-only
```

It reports missing profiles, legacy/modern counts, snapshots over 12 lights,
snapshots over two shadow spotlights, and draft/published profile mismatches.
It never updates snapshots. Any repair is a separate, staging-first operation
requiring approval. For the reader-first schema-v3 rollout, first deploy the
new backend with `SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION=2`; its response path
normalizes old snapshots for v3-capable readers while storage writes remain
v2. After the compatible frontend and backend are healthy, set the variable to
`3`, deploy/restart the backend, and only then enable cinematic-lighting
authoring and run `npm run config-snapshot:backfill` (dry-run before apply).
Roll back by restoring the compatible artifacts and pinning writes to `2`;
the writer keeps already-stored v3 rows at v3 while preventing new v2 rows
from being upgraded. Never delete or down-migrate schema-v3 snapshots already
stored.

For local cinematic-lighting verification, build first, then run the headed
matrix serially so GPU/browser work from parallel workers cannot contaminate
the samples:

```powershell
cd frontend
npm run build
$env:PERF_DEBUG="1"
$env:PERF_HEADED="1"
npx playwright test tests/performance.debug.spec.js `
  --grep "cinematic lighting budget matrix" `
  --headed --workers=1 --retries=0 --reporter=line
```

The attached evidence records the WebGL renderer, active R3F render count,
p95 frame interval, draw calls, triangles, and whether demand rendering becomes
idle for the 0/4/8/12-light matrix. It is frame-interval evidence, not GPU
timing. A headless or SwiftShader result is useful for functional regression
only; physical-device acceptance still requires approved headed checks on the
target integrated-GPU laptop and mobile device.

### Re-authoring a room asset for cinematic lighting

Room material repair is an offline asset-authoring step, not a runtime material
override. Keep the original object immutable and export to a new safe relative
key. With Blender 4.5 LTS available locally:

```powershell
cd backend
npm run asset:reauthor-room -- `
  --input storage/models/<source>.glb `
  --output storage/models/<new-derived-key>.glb `
  --blender C:\path\to\blender.exe `
  --ao-size 2048 `
  --report ..\artifacts\lighting-qa\<new-derived-key>-authoring.json
```

The command creates a dedicated AO UV set, physical glass and bounded emissive
fixtures, then rejects the output unless required glTF extensions and UV1 AO are
present. It also compares decoded source/output pixels for base-color, normal
and metallic-roughness textures so a Cycles bake cannot silently overwrite the
source maps. Run normal Asset validation against the derived file and visually
compare it in a disposable local showroom before any upload.

Uploading the new key to R2, changing a real draft reference and publishing are
separate authorized actions. Retain the previous Asset/key for rollback until
the cutover is explicitly accepted; never overwrite the existing object.

Public-origin availability is audited separately from R2/provider validation:

```powershell
cd backend
npm run asset:availability-audit -- --limit=100
```

This command is report-only unless `--apply` is explicitly supplied. Review its
cursor, referenced asset keys and `UNAVAILABLE` findings before any repair.
Enable `ASSET_PUBLIC_ENFORCEMENT=true` only after an approved audit/repair
window; it blocks publishing assets that have not recently verified through the
same public origin visitors use.

MODEL revalidation also calculates `metadata.modelComplexity`. Review hard-limit
validation errors and recommended warnings in Asset detail; optimize and upload a
new object rather than bypassing the budget. Do not estimate complexity from file
size. Product legacy environments can be inventoried without writes with:

```powershell
cd backend
npm run product:environment-audit
```

Applying an approved mapping requires the command's explicit apply flag; changing
published snapshots, importing HDR into R2, or running against staging/production
remains a separately authorized operation.

Before Product rollout, smoke editor, public detail, quick-view and Product modal
at Chrome 1280×720 on the integrated-GPU baseline. Confirm no third-party HDR
request, no loading overlay after a 4 s desktop/6 s constrained preparation
timeout, transition p95 below 33 ms and no continuous stall over 250 ms. Repeat on
a real mid-range Android device from 2023 or newer at staging; CI is not evidence
for physical-device GPU performance.

### Public catalog synthetic web-vitals profile

`npm run test:perf` uses a production Vite build served locally with gzip when
`PERF_DEBUG=1`; development-module timing is not accepted as release evidence.
The public catalog test clears browser cache before each cold navigation and
uses Chrome DevTools Protocol network throttling:
https://chromedevtools.github.io/devtools-protocol/tot/Network/.

| Profile | Latency | Download / upload | LCP limit | CLS limit |
| --- | ---: | ---: | ---: | ---: |
| Fast 4G | 20 ms | 4 Mbps / 3 Mbps | 2.5 s | below 0.1 |
| Slow 3G | 400 ms | 400 Kbps / 400 Kbps | 6.0 s | below 0.1 |

On 2026-07-25, three consecutive headless Desktop Chrome runs against the seeded
local backend recorded Fast 4G LCP `1.192–1.208 s`, Slow 3G LCP
`5.836–5.872 s`, and CLS `0.02087` for both profiles. Slow 3G improved about
16.6% from the approximately 7-second baseline. These are synthetic local
measurements, not field data and not physical-device evidence. Attach
`public-web-vitals.json` from the Playwright report when approving a release.

The preview worker requires headless Chromium and WebGL. Verify once after every
host/image change. Three.js warnings currently known:

- `THREE.Clock` deprecation originates from `@react-three/fiber@9.6.1` and is
  non-fatal; wait for an upstream stable Timer migration.
- `THREE.WebGLProgram` `X4122` precision diagnostics were emitted once by the
  local Chromium/ANGLE shader compiler while the real showroom assets loaded;
  rendering completed without an application exception. Treat this as a
  driver/compiler diagnostic unless it correlates with a visual defect or GPU
  regression; do not suppress it by changing application shaders blindly.
- Missing `KHR_parallel_shader_compile` occurs on unsupported/headless drivers;
  Three.js falls back. Use extension detection plus synchronous `compile()` only
  if warning-free logs become a release requirement.

### Preview-worker ownership, idempotency, and queue monitoring (P3) — closed 2026-07-26

`render.yaml` defines a `showroom-preview-worker` background service
(continuous, `node scripts/previewWorker.js`, `plan: standard`), but as of
2026-07-26 **this service has never actually been provisioned** (confirmed
via the Render API — only `showroom-api` and `showroom-api-staging` exist).
The `.github/workflows/preview-worker.yml` hourly cron
(`PREVIEW_WORKER_ONCE=1`, looped 10× per run to drain a backlog within one
invocation) is therefore the **sole, deliberate normal consumer** of
`AssetPreviewJob` rows today. If lower latency than an hourly cadence
becomes a real requirement, provision the `render.yaml` worker service and
retire the cron to manual/recovery-only use — do not run both continuously,
since that would only waste compute, not risk data corruption (see below).

**A forced double-claim can't corrupt state, and this is now proven by a
test, not just code review** (`backend/test/previewWorkerIdempotency.test.js`).
`claimNextPreviewJob` was already a proper compare-and-swap
(`updateMany({ where: { id, status: "PENDING" } })`) — at most one
concurrent caller can ever win a given row. Found and fixed a real gap
while writing that test, though: `markPreviewJobReady`/`markPreviewJobFailed`
used a plain unconditional `update`, so a job reset to `PENDING` by the
stale-job watchdog mid-render (its original attempt still running), then
re-claimed and completed by a second attempt, could still have its late
first-attempt result silently overwrite the second attempt's fresher one.
Fixed by conditioning both completion writes on `status: "PROCESSING"` too
— a late/duplicate write is now a no-op instead of a corruption.

Queue depth and oldest-pending-job age are exposed via
`npm run preview:queue:report -- --environment <target>` (mirrors the
`tour:runtime-mode:report`/`content:audit` scripts' shape — count-only, no
authored content or PII). This is what should feed an eventual O3/OPS-002
alert once an uptime/alerting destination exists; today it's a manual
check, not a subscribed alert.

### Upload-session expiry sweep

Apply migration `20260804133000_add_upload_session_sweeper` before enabling the
sweep. The command processes at most 50 total session candidates per invocation
across expiry and terminal reconciliation, and is read-only by default:

```powershell
cd backend
npm run upload-session:sweep:dry-run
$env:TARGET_ENVIRONMENT="staging"
npm run upload-session:sweep
```

Execute mode additionally requires `DATABASE_URL`, exact agreement between
`TARGET_ENVIRONMENT` and `SHOWROOM_ENVIRONMENT`, and—for staging/production—
independently supplied expected DB/storage/public-endpoint fingerprints plus
backend and Worker revisions. Production also requires
`--allow-production-cleanup --confirm-production-cleanup` on the underlying
script. A session is not eligible until both its session TTL and the maximum
persisted presigned-capability expiry have elapsed plus five minutes of grace.
`cleanupHold`, `recoveryRequired`, or an active cleanup claim always blocks a
new cleanup attempt. Expired/cancelled/failed sessions are eligible only without
an Asset. A completed session is eligible only with its Asset link intact, and
only its exact staging key is reconciled; the final key and Asset row are never
mutated by this sweep. Cancel and staged validation failure intentionally retain
bytes until these conditions are met.

The sweeper never falls back to ordinary `deleteObject`. It deletes staging
bytes only through a provider's verified `deleteObjectIfMatch` contract using
the exact observed generation/ETag. Before HEAD/delete it acquires a unique,
durable cleanup claim with a compare-and-set over terminal state, hold,
recovery, Asset link and row version. An interrupted claim is not automatically
reaped: it requires operator reconciliation because blindly retrying an
unknown storage step could delete a changed generation. After deletion the
sweeper immediately confirms absence, then checks again after 15 minutes. A
reappearing object is retained and the session enters `recoveryRequired`.
The current R2 adapter intentionally has no conditional delete implementation,
so an R2 object produces `CONDITIONAL_DELETE_UNAVAILABLE` and process exit code
2. This reflects the provider contract: Cloudflare's current S3 compatibility
table lists conditionals for GET/HEAD/PUT but not DeleteObject, and the Workers
binding exposes `delete(key)` without `onlyIf`. Do not emulate a conditional
delete with HEAD→DELETE. An age-only lifecycle rule is also not approved, even
on `uploads/sessions/`, because provider lifecycle cannot observe DB
`cleanupHold`/`recoveryRequired` and could erase recovery evidence. R2 staging
bytes therefore remain fail-closed until a real presign-freeze authority drains
every capability plus grace and a separately approved maintenance executor
performs deletion while that freeze is held, or the provider exposes an atomic
conditional delete primitive. Staging negative controls, provider read-back and
alert rehearsal remain mandatory before any production deletion.

## Data retention (DATA-003)

`backend/src/lib/retentionService.js` defines explicit, bounded-batch
retention for the bounded categories below. Each category deletes at
most one bounded batch (`RETENTION_BATCH_LIMIT = 500` rows) per invocation —
draining a large backlog means running the script repeatedly (e.g. on a
schedule), not widening the batch.

| Category | Default window | What "stale" means |
| --- | --- | --- |
| `session` | 30 days | expired or revoked more than N days ago (live sessions are never touched) |
| `loginAttempt` | 90 days | older than N days (lockout logic only ever reads the last 15 minutes — see `LOCKOUT_WINDOW_MS` in `authService.js`) |
| `auditEvent` | 365 days | older than N days |
| `accountToken` | 30 days | used, or expired, more than N days ago |
| `closedAccount` | 90 days | an ACC-004-anonymized `CUSTOMER` row (`status: DISABLED`, email matching `closed-*@closed.invalid`) whose `updatedAt` (the closure timestamp — there is no separate `closedAt` column) is more than N days old. Scoped tight enough that a STAFF account an admin merely disabled can never match. |
| `previewJob` | 30 days | a terminal (`READY`/`FAILED`) `AssetPreviewJob` bookkeeping row, more than N days past `completedAt`. The referenced output *asset* is never touched here — see `preview:cleanup` above for orphaned preview assets, which is judged by reference, not age. |
| `assetValidationRun` | 30 days | a completed full-library validation run more than N days past `completedAt`; child results cascade. PENDING/RUNNING runs are never removed by retention. |
| `softDeletedRecord` | 30 days | an Asset/Product/Showroom row with `deletedAt` set, more than N days ago. Nothing in the app sets `deletedAt` yet (grep confirms it exists only as a read-side filter), so this is currently a no-op — it exists so a future soft-delete write path has a tested hard-delete counterpart from day one. Assets get an extra reference check before hard-delete (mirrors `cleanup-assets.js`) and are skipped, not deleted, if still referenced. |

Every window is a deliberate policy choice, not a technical constraint, and
is overridable per category without a code change via
`RETENTION_DAYS_<CATEGORY>` env vars (e.g. `RETENTION_DAYS_AUDIT_EVENT=730`).

```powershell
cd backend
npm run retention:cleanup:dry-run
npm run retention:cleanup
```

`retention:cleanup:dry-run` is read-only and reports `scanned`/`would
delete`/sample ids per category. `retention:cleanup` (`--execute
--confirm-delete`) requires an explicit `TARGET_ENVIRONMENT=local|staging|
production` and refuses to run against a production-looking `DATABASE_URL`
unless `TARGET_ENVIRONMENT=production` plus `--allow-production-delete
--confirm-production-delete` are also passed. Always run the dry-run first and
keep its output for comparison with the applied run, same as the
preview-cleanup convention above.

`scripts/cleanup-assets.js` is now a read-only legacy classifier. Its old
`--execute` path is deliberately disabled because it cannot provide an exact
approved manifest, durable per-candidate journal, quarantine integrity proof,
or DB/R2 crash recovery. Do not substitute direct SQL or R2 deletion. Asset
cleanup writes remain unavailable until the manifest-driven executor in
`tasks/plan.md` passes focused tests and staging apply/rollback rehearsal.
The Admin `DELETE /api/admin/assets/:id` and `POST
/api/admin/assets/delete-invalid` paths are also fail-closed with
`ASSET_DELETION_REQUIRES_APPROVED_CLEANUP`; the Admin UI does not expose these
actions. Legacy provisional-Asset upload create/complete/cancel endpoints are
also disabled outside tests with `LEGACY_ASSET_UPLOAD_DISABLED`, and their retry
panel is hidden; operator triage must not re-enable their unfenced write path.
The implemented core can build a bounded typed inventory, canonicalize
and SHA-256 a versioned cleanup manifest, and fail a dry-run on exact live
inventory digest, runtime binding, live-reference, AssetUsage reconciliation,
row-version, upload-session ownership/capability state, private object identity,
or live public HEAD+Range identity uncertainty. Approval also rejects inventory
older than five minutes, incomplete per-Asset coverage, AssetUsage cardinality
drift, missing write-lock/presign-freeze evidence, and batches above five cleanup
units (the production canary is exactly one). A cleanup unit is the logical
Asset plus its approved row/final/staging records, not each raw candidate row;
the canonical candidate identities are bound to approval by
`candidateSetDigest`. Database scans stop at a hard
10,000-row ceiling; relation fanout and JSON snapshot bytes are bounded; exact
object/public probes use fixed concurrency and abort timed-out private HEADs.
Migration `20260804153000_add_asset_cleanup_journal` adds the durable operation
and application-enforced append-only candidate event journal. Migration
`20260804154000_add_asset_presign_leases` makes every active Admin upload path
(upload sessions, legacy compatibility path, and signed avatar uploads) register
a conservative capability lease before signing. The historical
`20260804155000_harden_asset_cleanup_coordination` checksum is unchanged.
Forward preflight `20260804154500_preflight_asset_cleanup_coordination` rejects
pre-existing operations before coordination DDL and installs a temporary DB
trigger that fences new registration until hardening finishes. Its transaction
takes the cleanup advisory lock and a table lock before the zero-row check, so
registration cannot enter between the check and trigger installation; such
state must be reconciled rather than guessed. Transactional forward migration
`20260804156000_bind_asset_cleanup_approval` takes the maintenance advisory
lock and adds candidate digest/logical-unit, DB fingerprint, backend revision,
deployment epoch, approval expiry, and attestation fields with idempotent column
creation for the one recognized interim layout, then removes the temporary
trigger. Render first runs `npm run asset-cleanup:migration-preflight`, which
accepts only recognized ordered states across cleanup migrations `154500`
through `157000`, requiring zero cleanup operations until the binding migration
has applied. Current schema may retain durable cleanup history. It binds all four migration
checksums, the target `DATABASE_URL?schema=`, tracked cleanup-column
type/nullability/default contracts, the temporary fence, and the runtime
identity singleton contract. Unknown cleanup checksums or tracked-contract drift
fail closed; this sentinel is not a general whole-database drift detector.
Migration `20260804157000_add_asset_runtime_identity` creates a constrained
singleton installation UUID used in database binding. `verify-migrations.js` proves a
schema-clean preflight failure and upgrade from an already-applied historical
`155000` checksum and the recognized interim layout, plus real concurrent insert
blocking between the zero-row check and committed trigger. It also deploys into
a non-`public` target schema and proves a nullable-column drift is rejected.

If `20260804154500_preflight_asset_cleanup_coordination` is recorded failed
because operations already existed, first preserve evidence and reconcile those
operations under explicit authorization. After the read-only preflight reports
an accepted zero-operation layout, and only then, mark that migration for retry:

```bash
npx prisma migrate resolve --rolled-back 20260804154500_preflight_asset_cleanup_coordination
npm run asset-cleanup:migration-preflight
npm run prisma:migrate:deploy
```

Never use `migrate resolve` to bypass unreconciled rows, an unknown checksum, or
schema drift.
Lease registration and cleanup activation share an advisory lock. `ACTIVE`
leases block indefinitely; settled/unknown deadlines are recomputed after the
signing callback, and activation also checks persisted upload/avatar capability
expiry plus five minutes. After the lease-aware backend revision is live on all
signers, attest that exact revision and start the 24h05 pre-lease drain with:

```bash
npm run asset-cleanup:attest-presign-deployment -- \
  --expected-backend-revision=<sha> \
  --expected-backend-deployment-epoch=sha256:<digest> \
  --expected-database-fingerprint=sha256:<digest>
```

`TARGET_ENVIRONMENT` must equal `SHOWROOM_ENVIRONMENT`; the expected SHA,
deployment-epoch fingerprint and database fingerprint must match the running
process and connected `DATABASE_URL`. On the current single-instance Render API,
the epoch is derived from Render's documented unique `RENDER_INSTANCE_ID`;
non-Render environments derive it from `ASSET_PRESIGN_DEPLOYMENT_EPOCH`, whose
nonce must change for every deployment/restart, including a rollback or same-SHA
redeploy (https://render.com/docs/environment-variables). Registration persists
`approvalValidUntil`, the earlier of manifest expiry and the five-minute
inventory freshness boundary. A new operation rejects an expired artifact, but
an exact lost-response retry returns the already committed operation even after
expiry. PostgreSQL `clock_timestamp()` is read only after the maintenance lock
is acquired, so lock contention cannot preserve a stale transaction-start time.
That trusted wall clock gates the single atomic `PLANNED` to
`RUNNING` activation; per-candidate registration cannot strand an already
running multi-candidate operation at the expiry boundary. Activation compares
the operation and barrier to the current process's environment, DB fingerprint,
revision, and deployment epoch. Every later journal mutation, rollback-state
change, and non-idempotent finalization rechecks the same runtime binding; a
restart, deploy, or restore requires separately authorized recovery rather than
continuing under copied state. Production additionally requires
`--allow-production-attestation --confirm-production-attestation`. Never roll
back to a pre-lease signer after attestation. If that occurs, roll forward to
the lease-aware revision, re-attest, and wait the full drain again. Do not clear
a crashed `ACTIVE` lease manually.
Successful settled leases older than 30 days are pruned only by the explicitly
confirmed `npm run upload-session:sweep`; `ACTIVE` and `UNKNOWN` evidence is
never removed by that retention path.

Local and private R2 providers can create a private
`cleanup-quarantine/<operation-uuid>/<source-key>` copy without deleting the
source. `cleanup-quarantine/` is reserved: ordinary Asset keys and every generic
provider put, presigned PUT, presigned read, promotion, public-URL resolution,
and unprivileged delete reject it, including mixed-case variants.
`quarantineObject` alone may
write the exact lowercase `<operation-uuid>/<source-key>` mapping. Local bytes live outside the public
`/storage` root and use a strong file generation fence; reconciliation
re-inspects the current source path after hashing. The destination is no-clobber
and both byte streams must produce the same SHA-256; R2 source GET is additionally
ETag-fenced. A retry
reconciles an exact existing copy after crash/lost response and rejects any
digest drift. The schema-v2 create-only filesystem evidence adapter exact-replays
identical canonical records whose digest also binds the environment, and rejects
conflicting replay/symlinked boundaries/unknown
environments, and remains local/staging-only rather than provider WORM. There is still deliberately
no apply command. The remaining mandatory blockers are: an enforced lock/lease
for every content/reference writer and non-HTTP worker, a production external
append-only authority, crash-safe apply/compensation and exact-key restore,
staging late-PUT/apply/rollback rehearsal, selective DB graph rollback, and
production authorization. Before any attestation, provider evidence must also
prove the old Render signer no longer serves traffic and the API remains a
single instance. `RENDER_INSTANCE_ID` identifies only the current instance; a
multi-instance service requires a separate deployment-wide convergence design.

The database fingerprint hashes the credential-free endpoint/schema together
with the `AssetRuntimeIdentity.installationId` singleton, current PostgreSQL
database OID, and external `ASSET_DATABASE_GENERATION` nonce. The nonce lives in
the provider control plane, outside database backups, is mandatory for cleanup
evidence, and must be a new random value after every restore/clone/swap. A
logical restore/recreate also changes the OID. For every approved restore, keep
the API and all cleanup executors stopped, select the exact target schema from
`DATABASE_URL?schema=`, rotate both the external nonce and installation UUID,
and reconcile every `RUNNING`, `FAILED`, or `ROLLBACK_REQUIRED` operation under
explicit recovery authority before service resumes:

```sql
BEGIN;
LOCK TABLE "<target_schema>"."AssetRuntimeIdentity" IN ACCESS EXCLUSIVE MODE;
UPDATE "<target_schema>"."AssetRuntimeIdentity"
SET "installationId" = gen_random_uuid()::text
WHERE "id" = 'primary';
COMMIT;
```

Verify exactly one row changed and query active cleanup statuses in the same
qualified schema. Do not resume while any active state is unreconciled. Prove an
old active operation now fails `CLEANUP_RUNTIME_BINDING_MISMATCH`; never copy an
approval/barrier across rotation. Manifest collection requires
`SHOWROOM_ENVIRONMENT`, the deployed backend
revision (`RENDER_GIT_COMMIT` or `GIT_COMMIT_SHA`), a deployment-epoch source
(`RENDER_INSTANCE_ID`, or the rotated `ASSET_PRESIGN_DEPLOYMENT_EPOCH`
fallback), and
`ASSET_WORKER_REVISION` plus the external `ASSET_DATABASE_GENERATION`. DB and storage identities are emitted only as SHA-256
fingerprints; the raw installation UUID and DB OID are not emitted. Staging must use the separate `showroom-staging-assets` R2 bucket
and Worker environment declared in `workers/asset-proxy/wrangler.jsonc`; verify
with `npm run deploy:staging:dry-run`, then create/bind/deploy only after
Cloudflare authentication and provider read-back.

## External smoke and rollback

Root scripts:

```powershell
npm run staging:read
npm run staging:account
npm run staging:write
```

`staging:write` is currently intentionally fail-closed before any mutation.
The retired smoke used the legacy provisional-Asset upload API and depended on
the disabled hard-delete endpoint, so it could not prove self-cleanup. Re-enable
this gate only after its replacement uses `AssetUploadSession`, requires the
dedicated staging Worker URL, and cleans through the approved
manifest/journal/quarantine executor with verified rollback.

External writes, migrations, backfills, R2 repair, push/deploy, and final GO need
explicit authorization. Rollback application code independently from additive
schema where possible; do not drop new tables or data during an emergency code
rollback.
For Product 3D rollback, deploy the previous artifact and set
`ASSET_PUBLIC_ENFORCEMENT=false`; retain additive availability/complexity metadata
and the Environment catalog. Do not roll back by deleting verification records.
