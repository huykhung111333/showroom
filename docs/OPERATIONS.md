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

cd ../frontend
npm install

cd ..
npm run dev
```

`npm run dev` starts the frontend and API together; press `Ctrl+C` once to
stop both processes. It uses `backend/.env` as the source of local R2
credentials, ignoring stale `R2_*` variables inherited from the terminal.

Run the asset Worker separately only when it is needed:

```powershell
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
  deployment uses `SESSION_COOKIE_SAMESITE=lax` with Secure cookies. Any future
  cross-site frontend/API deployment requires `none` and Secure cookies.
- Storage: `STORAGE_PROVIDER`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`,
  `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, optional `R2_SESSION_TOKEN`,
  `R2_PUBLIC_BASE_URL`. `R2_PUBLIC_READ_ONLY=true` is development-only and
  permits validated reads through the public Worker; it cannot upload or render
  previews.
- Asset limits and preview: `ASSET_MAX_*`, `PREVIEW_TOKEN_TTL_DAYS`,
  `PREVIEW_WORKER_*`, `PREVIEW_RENDER_TIMEOUT_MS`, `PREVIEW_STORAGE_ORIGIN`.
- Account rollout: `CUSTOMER_REGISTRATION_ENABLED`,
  `CUSTOMER_GOOGLE_AUTH_ENABLED`, `CUSTOMER_COMMUNITY_ENABLED`,
  `ACCOUNT_PROFILE_ENABLED`, `PROFILE_AVATAR_ENABLED`, `ACCOUNT_LIBRARY_ENABLED`,
  `ACCOUNT_HISTORY_ENABLED`; all default false. Community uses bounded
  `COMMUNITY_CREATE_PER_HOUR_USER`, `COMMUNITY_CREATE_PER_HOUR_IP`,
  `COMMUNITY_UPDATE_PER_HOUR_USER`, `COMMUNITY_REPORT_PER_HOUR_USER`, and
  `COMMUNITY_REPORT_PER_HOUR_IP` limits. Production currently enables all seven
  flags, while staging returns all false (verified 2026-10-15). Default values
  must not be described as runtime state. Real email delivery and authenticated
  Customer/Admin flows still need current evidence.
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

The 2026-10-15 read-only verification found frontend, API live/ready and public
asset Worker health returning 200. Seven signed-out Customer pages rendered in
isolated Chromium without JavaScript exceptions. Login/registration expose the
Google link; profile/security/privacy/community require sign-in. Anonymous
profile, export, sessions, avatar, library, activity and Admin requests return
401 with request IDs. Sampled public Product review and Showroom comment lists
return 200. No Customer registration, email, OAuth initiation/callback, login, avatar
upload, contribution, moderation or account closure was performed.

Operational recovery verified on 2026-10-15:

- The approximately 38-hour clock error is corrected. NTP requests to Ubuntu,
  Cloudflare and Google time servers received no response; the host firewall
  allows outbound traffic. This locates the observed failure on the external
  NTP path without proving the provider's exact filtering rule. Ubuntu's
  `htpdate` 1.3.7 now runs enabled with the certificate-verified HTTPS sources
  and polling limits in `deploy/production/htpdate.default`. Query mode reports
  no correction needed. `systemd-timesyncd` is disabled to avoid competing clock
  writers. Measure actual time against external references; NTP-specific status
  is not acceptance evidence for this HTTPS fallback. Earlier VPS log/backup
  timestamps remain unreliable for dating the start of the incident.
- The GitHub `vuhera-uptime-monitor` runner is online, its service is enabled,
  and `recovery.conf` sets `Restart=always` with a 30-second delay while retaining
  the existing non-root hardening. Two queued scheduled health jobs completed
  successfully, including run `38686084304`. This restores current probes,
  not the missing observation history or the 30-day SLO evidence.
- The backup upload and off-site restore scripts use Git mode `100755` and
  are executable on the VPS (mode `750`). Preserve these modes when packaging
  a release. The backup unit now completes successfully. Its order is local dump,
  encrypted upload/remote retention manifest, then local pruning. A fresh R2
  download matched the encrypted checksum; decrypted bytes matched the source
  dump checksum and the remote retention manifest matched its local copy.
  Downloaded off-site and local dumps each restored 64 public tables in
  disposable databases. Remote retention held 14 daily and three weekly
  archives, within the 14/eight policy. The daily timer is active again.

For a replacement VPS where NTP is still unavailable, apply the reviewed
configuration from the source checkout. Mask the package service during
installation so its default unverified HTTP sources cannot start:

```bash
systemctl mask htpdate.service
apt-get install --no-install-recommends htpdate
install -m 644 deploy/production/htpdate.default /etc/default/htpdate
systemctl disable --now systemd-timesyncd.service
systemctl unmask htpdate.service
systemctl enable --now htpdate.service

runner_dropin=/etc/systemd/system/actions.runner.huykhung111333-showroom.vuhera-uptime-monitor.service.d
install -d -m 755 "$runner_dropin"
install -m 644 deploy/systemd/actions-runner-uptime-monitor.service.d/recovery.conf "$runner_dropin/recovery.conf"
systemctl daemon-reload
```

Useful read-only checks on the VPS:

```bash
date -u
systemctl show htpdate.service -p ActiveState -p UnitFileState
htpdate -q -c -4 -n -p 1 https://www.google.com/ https://www.bing.com/ https://api.github.com/
systemctl show actions.runner.huykhung111333-showroom.vuhera-uptime-monitor.service -p ActiveState -p SubState -p Result
systemctl show vuhera-backup.service -p Result -p ExecMainStatus -p ExecStartPost
stat -c '%a %n' /opt/vuhera/current/deploy/production/upload-offsite-backup.sh
```

### VPS production

The production release root is `/opt/vuhera`. Immutable source snapshots live
under `releases/<release-tag>`, the active release is the `current` symlink,
secrets live only in `shared/.env.production` with mode `600`, and logical
PostgreSQL backups live under `backups/postgres`.

```bash
# Deploy the already-uploaded immutable release.
cd /opt/vuhera/releases/<release-tag>
RELEASE_TAG=<release-tag> ./deploy/production/deploy.sh

# Roll back application images; this never removes or down-migrates data.
/opt/vuhera/current/deploy/production/rollback.sh <prior-release-tag>

# Status and sanitized operational logs.
cd /opt/vuhera/current
RELEASE_TAG=$(cat .release-tag) docker compose --env-file /opt/vuhera/shared/.env.production -f compose.production.yaml ps
RELEASE_TAG=$(cat .release-tag) docker compose --env-file /opt/vuhera/shared/.env.production -f compose.production.yaml logs --tail=200 api frontend preview-worker
sudo journalctl -u nginx --since today
sudo tail -n 200 /var/log/nginx/error.log
df -h
free -h
systemctl list-timers 'vuhera-*' 'certbot*'
```

`deploy.sh` builds versioned images, starts PostgreSQL, creates a checksummed
logical backup, applies Prisma migrations, idempotently seeds the SYSTEM_ADMIN,
starts the application services, verifies API/frontend health and rejects a
restarting preview worker before atomically switching `current`. Database
rollback is deliberately not automatic.

A frontend-only refresh is a separate, scoped operation when backend, shared
contracts, Compose configuration and dependency locks are unchanged from the
running application. Hold the same `shared/deploy.lock`, verify the immutable
source archive checksum and record the previous release and all running
container/image IDs. Build only `frontend`, probe its health, index and static
assets in a temporary container bound to VPS loopback, then activate it with
`up -d --no-deps --no-build frontend`. Verify frontend health, API readiness,
public HTML and unchanged non-frontend container IDs before atomically switching
`current`. Do not run migrations or seed commands for this operation.

Because Compose uses one `RELEASE_TAG`, alias the existing `api`, `migrate` and
`preview-worker` image IDs under the new tag without rebuilding or restarting
them. Record their original release and exact IDs in
`.inherited-runtime-images.tsv`, with `.source-commit` and `.release-scope` next
to `.release-tag`; a new tag alone does not prove a backend upgrade. Keep the
previous frontend image and source directory. To roll back just this UI, run
the previous release's Compose file with its tag and
`up -d --no-deps --no-build frontend`, verify health, and atomically point
`current` back to that directory. A failed application-wide gate remains a
failed gate; record its cause and the scope retained by the UI-only release.

The active source/frontend release verified on 2026-10-15 is
`release-homepage-20261015-23eb2997`, from commit
`23eb299717c3119b118bff69655823fe3114dd6e`. The uploaded Git archive SHA-256 is
`2abd3ce2f20b3cc344f1454b33da3e0d88f9c3f6f6502119c7448e1d1af97bdf`.
The `current` symlink, `.release-tag` and running frontend image agree. The
loopback canary, active frontend and public HTML matched, including entry
`/assets/index-BJOn2D4q.js`. Frontend health and API readiness passed; all
non-frontend production and staging container IDs matched their pre-release
values. API and preview worker retain their `871d4711` images. Their aliases
under the new Compose release tag reference the same image IDs; inspect
`.inherited-runtime-images.tsv` for provenance. No migration, seed or data
write was part of this deployment.

The previous UI remains available as
`release-notes-toolbar-fix-20260925T001700Z-871d4711` for frontend-only rollback
using the procedure above. The source branch is
`codex/landing-release-20261015`; subsequent test/documentation commits do not
change the released frontend files. Remote CI run `38767950683` and the local
full release gate failed on existing backend `proxy-addr` (critical) and `sharp`
(high) advisories. The frontend production audit had no high/critical finding.
Frontend lint, i18n, unit/component tests, browser checks and build/bundle gates
passed separately; do not report this as a green application-wide gate.

`vuhera-backup.timer` runs daily at 02:15 Asia/Ho_Chi_Minh and keeps 14 days
locally. It runs as root solely because the production environment file is
root-owned `0600`; this avoids widening its access to the deploy account.
`verify-backup-restore.sh` verifies the latest checksum and restores it into an
isolated temporary database before dropping only that temporary database.
The intended off-site step, `upload-offsite-backup.sh`, encrypts the dump using
the root-only recovery key's recipient certificate before uploading to the private R2 backup
bucket. It retains 14 daily archives and eight Sunday ISO-week copies, writing a
remote retention manifest before it deletes only candidates named in that
manifest. `verify-offsite-backup-restore.sh` decrypts a downloaded encrypted
archive and restores it into a disposable database. `vuhera-docker-maintenance.timer`
prunes unused images/build cache older than 14 days weekly and never prunes
volumes.

### VPS outbound-network recovery

An `Online` status, working SSH, or a healthy local `/api/ready` does not prove
that the VPS can reach the Internet. Before treating a failed image build as an
application failure, check the exact outbound path from the host:

```bash
getent ahostsv4 registry-1.docker.io
curl --fail --silent --show-error https://registry-1.docker.io/v2/ >/dev/null
dig +time=2 +tries=1 @8.8.8.8 registry-1.docker.io A
ip route
ping -c 2 <default-gateway>
tracepath -m 4 -n 1.1.1.1
```

The provider's embedded VPS panel is reached through service detail →
`Networking`. It may expose only firewall plans, IPs, reverse DNS, and load
balancing; it does not necessarily control guest DNS or upstream egress. If the
gateway is reachable but public IP/DNS probes fail while the host firewall has
an `OUTPUT ACCEPT` policy, stop the deployment and ask the VPS provider to
restore upstream outbound connectivity. Do not try to work around that fault by
pinning Docker Hub IPs or weakening host firewalls.

Only change `/etc/netplan/99-virt-eth0.yaml` when the provider has supplied a
working resolver or confirmed a guest-side DNS fault. Keep an independent SSH
or provider-console session open, back up the exact file, use `netplan try`,
then re-run the probes above before starting a new release. A successful
registry probe is required because the Compose release build resolves both the
Node and Nginx base images. Never put a VPS password in tickets, terminal logs,
or repository files; rotate any password exposed outside its intended secret
store.

Nginx configuration is in `deploy/nginx/`. Always run `nginx -t` before reload.
The apex is canonical, `www` redirects permanently, `/api/` is never cached,
and the frontend receives HSTS/CSP and the other tracked security headers.
`cloudflare-realip.conf` trusts `CF-Connecting-IP` only from Cloudflare's
published IPv4/IPv6 prefixes so Nginx logs, audit attribution and API rate
limits use the visitor address. Reconcile that tracked list with
`https://www.cloudflare.com/ips/` during routine network maintenance.
Certbot uses `/var/www/certbot` and its system timer; verify renewal with
`sudo certbot renew --dry-run` after certificate or proxy changes.

`render.yaml` configures Render's single HTTP health check as `/api/ready`,
because Render uses it to decide when to route traffic. Configure any separate
uptime/liveness monitor to call `/api/live`; verify that provider setting during
the approved deployment review.

Vercel must apply the tracked `frontend/vercel.json` header rule to every
frontend route. Verify CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, and the deny-by-default sensitive capability
`Permissions-Policy` after deployment. HSTS remains provider-managed; the
application config must not override or weaken it.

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

Two audit commands run as part of `release:verify`; both read the same
canonical exception inventory: `scripts/dependency-audit-policy.json`.

`scripts/audit-gate.js` runs `npm audit --omit=dev` for `backend`,
`frontend`, and `workers/asset-proxy`. Any high/critical finding in the
production dependency graph fails the gate unless it matches an approved,
unexpired temporary exception in `scripts/dependency-audit-policy.json`.
Dev/build-only findings — present with a plain `npm audit` but not with `--omit=dev` — are
reported for visibility only and never gate.

Each exception entry must record `package`, `workspace`, `advisory`,
`reachability` (why the vulnerable code path is not exposed in production),
`mitigation`, `owner`, `expiry` (ISO date; expired entries fail the gate
again), and `approved: true`. As of 2026-07-25 seven approved exceptions
cover: the `sharp`/`ndarray-pixels`/`@gltf-transform/functions` chain
(vulnerable nested `sharp@0.34.5`, only reachable from the manually-invoked
`backend/scripts/optimizeAssets.js`, never loaded by the running server) and
the `prisma`/`@prisma/dev`/`find-my-way` chain (reachable only via
`@prisma/client`'s `prisma` peerDependency edge, never imported by server
code); and frontend's `react-router` RSC-mode CSRF advisory (this app never
enables RSC). All seven expire 2026-10-23 — re-review before then. Fixing any
of them for real needs a semver-major dependency bump (`@gltf-transform/functions@3.4.2`
with a representative GLB/texture corpus pass, or `react-router@8` with a
routing/E2E regression pass) and is tracked separately, not done as part of
wiring this gate.

As of 2026-08-22, temporary backend entries for `@prisma/config` and
`deepmerge-ts` expire 2026-09-21. They are restricted to Prisma CLI reads of
this repository's trusted local configuration and are not loaded by the server
runtime. Re-review them on every Prisma upgrade and remove them as soon as
upstream resolves the chain.

`npm run security:audit` (`scripts/verify-dependency-audits.js`) is a second,
independently-maintained gate against `scripts/dependency-audit-policy.json`
— the machine-readable reachability inventory for backend, frontend, and
asset Worker npm advisories. It re-runs both tracked source commands
(`npm audit --omit=dev --json` and `npm audit --json`) in every workspace.
Runtime high/critical findings must carry a temporary exception with owner,
mitigation, and unexpired date; unclassified, stale, or still-pending
remediation entries fail closed. Development-only findings remain separately
reported. Policy matches the exact npm advisory ID set and affected range for
each workspace/package; a new advisory on an excepted package is not inherited
by the old exception.

As reviewed on 2026-09-04, the only findings are the temporary Prisma CLI-path
exceptions recorded in the policy. Frontend's transitive `browserslist` no
longer appears in the npm advisory report and its stale development-only record
was removed; `nanoid` remains patched at `3.3.18`. An empty `findings` array
remains an explicitly valid policy state.
The obsolete package-level `security-exceptions.json` was removed. Both
`scripts/audit-gate.js` and `npm run security:audit` read the canonical policy,
so a stale package name cannot silently waive a future advisory.

The backend pins every transitive Sharp edge to the direct patched Sharp line
through npm's documented `$sharp` override reference:
https://docs.npmjs.com/files/package.json/#overrides. Do not remove that
override until `ndarray-pixels` declares a non-vulnerable compatible range.
After any GLTF/image dependency change, run the dependency-tree assertion and
the embedded PNG/JPEG GLB corpus in `backend/test/gltfDependencySecurity.test.js`.

### Canonical exception inventory

`scripts/dependency-audit-policy.json` is the only approved exception inventory.
Both `scripts/audit-gate.js` and `npm run security:audit` fail closed against it.
The legacy root `security-exceptions.json` is intentionally removed; do not add
a second exception file. As of 2026-08-22, the temporary production entries
cover only the Prisma CLI configuration chain and retain their documented
owners, mitigations, and expiry dates in the canonical policy.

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
3. The VPS `deploy/production/deploy.sh` runs `npm run prisma:migrate:deploy`
   after the checksummed backup and before replacing API/frontend/worker
   containers. A failed migration fails the release; `npm start` is
   schema-read-only, so keep migrations additive and backward compatible.
4. Deploy the versioned Compose release with verified environment values and
   CORS/cookie settings; deploy the asset Worker separately when it changes.
5. Probe `/api/live`, `/api/ready`, and `/api/health` separately.
6. Run read-only smoke. Run write smoke only on staging with explicit approval
   and cleanup enabled.
7. Roll out account flags one dependency layer at a time and retain a rollback
   window. Disabling flags hides traffic without deleting additive account data.

Production migrations run only through the VPS release procedure above.
`render.yaml` is a legacy provider configuration; its pre-deploy migration
hook is not the current production path. `backend/package.json`'s `start`
script runs only `node src/server.js`. A manual `npm start` does not apply
migrations. Every release must verify the separate migration step before
the new process receives traffic.

Production provider facts verified on 2026-08-12:

- `vuherastudio.cloud` and `www.vuherastudio.cloud` are Cloudflare-proxied and
  reach the Ubuntu VPS. The apex is canonical and `www` redirects to it.
- The VPS runs PostgreSQL 17, API, frontend and preview worker through
  `compose.production.yaml`; only host Nginx is public. The first VPS database
  was intentionally initialized without importing legacy Render data after
  explicit owner approval.
- A Let's Encrypt certificate covers both hostnames and Certbot has a renewal
  timer. Cloudflare Full (strict) and Always Use HTTPS were verified through
  the Cloudflare API on 2026-09-04; do not infer either setting from origin
  behavior alone.
- R2 bucket and public Worker credentials were transferred through the secure
  VPS environment file; no asset bytes are stored in application images.
- The production incident owner, uptime-alert destination, and off-host backup
  destination remain unset. Sentry runtime configuration is present, but its
  destination still needs an independent delivery check.

## Frontend security headers (SEC-001, SEC-002)

Host Nginx now sets the production `Content-Security-Policy` (including
`frame-ancestors 'none'`), `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`
on every route, including `/admin`. The legacy `frontend/vercel.json` retains
equivalent rules for the former hosting path. Verified locally (2026-07-25): built
`dist/` served with these exact headers via a local static server, driven
with a real browser (chrome-devtools) across `/`, `/products`,
`/products/:id`, `/showrooms`, `/showrooms/:id`, and `/admin` — zero CSP
violations, `frame-ancestors`/`X-Frame-Options` present on every response,
and the admin `noindex` meta tag (moved from an inline `<script>` in
`index.html` into `src/main.jsx` so `script-src` needs no `'unsafe-inline'`)
still injects correctly.

The Nginx and legacy Vercel policies hardcode the asset Worker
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
session. Production currently configures `EMAIL_PROVIDER=resend`, confirmed by
read-only inspection on 2026-10-15; delivery was not exercised. The local `log`
adapter prints a link and does not deliver mail.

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

Google Customer identity defaults off in code but is enabled in production.
A password Customer starts an explicit link at `POST /api/profile/google/link`
only after confirming the
current password; the callback must retain the exact opaque Customer session.
A Google-only Customer starts closure at `POST /api/profile/google/close`; the
provider callback must carry a fresh `auth_time`, match the linked immutable
subject and the exact original Customer session. Closure explicitly removes raw
provider subjects, writes versioned HMAC tombstones for 90 days, and relies on
the restrictive FK to block any unreviewed hard-delete path. Keep a previous
tombstone secret/key version configured throughout its 90-day rotation window.
Verify scheduled retention and fresh callback behavior for the enabled capability:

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
Production currently enables avatar/profile despite the missing cleanup
executor, queue-monitoring and staging cleanup/rollback evidence. Reconcile
this exposure with the release owner before further rollout; do not infer
cleanup safety or change runtime flags from this document alone. The reserved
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
| Frontend availability | 99.5% monthly | Single VPS deployment; target is an initial availability objective. |
| API availability | 99.5% monthly | Single VPS deployment, with no multi-region failover. |
| API p95 latency | 500 ms | Initial health-API target; do not claim compliance before 30 days of samples. |
| 3D viewer load success rate | 98% | Allows for real-world asset/network failures without masking a systemic regression. |
| Preview queue oldest-job age | 10 minutes | Matches `PREVIEW_RENDER_TIMEOUT_MS`-scale expectations for the preview worker. |

The GitHub Actions workflow `Production Health Check` is configured to run
public VPS live/ready, Worker and frontend probes every 15 minutes, with three retries and
a deduplicated owner-assigned incident issue. It runs only on the repository's
`uptime-monitor` self-hosted runner because the private repository consumed its
GitHub Free hosted-runner allowance. The runner is a dedicated non-root VPS
service with no Docker group access, no Linux capabilities, a private `/tmp`,
read-only system paths, and a writable runner directory only; this workflow does
not check out repository code and uses only `curl` and Python's standard
library. Install it with
`deploy/production/install-github-uptime-runner.sh`, passing the one-hour
registration token over standard input. No runner token belongs in an
environment file or repository. These targets require 30 days of production
observation before compliance is claimed. A manual dispatch with
`simulate_failure=true` appends a reserved `.invalid` URL, creates a separate
`[test] Production uptime incident`, and does not contact a failed production
service. Close that test issue only after recording the workflow evidence. On
2026-09-05 the healthy dispatch passed, and the controlled dispatch created and
assigned test issue `#33`; it was then closed with an audit comment. The runner
was recovered on 2026-10-15 and two queued scheduled probes passed. Its new
30-second restart policy is in
`deploy/systemd/actions-runner-uptime-monitor.service.d/recovery.conf`.
The earlier monitoring gap still prevents a 30-day availability claim.

## Error monitoring (OPS-002/O3) — production verified 2026-09-05

- **Backend:** production uses `@sentry/node` through
  `backend/src/lib/monitoring.js` and sanitized error middleware. `SENTRY_DSN`
  is injected only through the VPS root-owned environment file; it is never
  documented or committed.
- A controlled production background exception created a Sentry issue and
  triggered the active Email alert rule for `node-express`.
- Sentry Email Routing selects `huykhugclone98@gmail.com` for `node-express`.
  The mailbox owner confirmed receipt of Sentry’s “New issue” alert. Incident
  ownership remains the current account owner.
- Staging has no copied production Sentry DSN or credential. Add a distinct
  staging DSN only after its alert destination is defined.

### Showroom Editor funnel events

The frontend records the closed set `showroom_editor.opened`, `.ready`,
`.first_asset_placed`, `.preview_entered`, `.validation`, `.publish`,
`.recovery`, and `.task_duration`. Attributes are limited to `action`,
`reason`, `result`, and `source`; values must be stable codes, not user text.
The client-side adapter is failure-isolated, so unavailable or rejected Sentry
events cannot interrupt editing. Confirm dashboard delivery only during a
separately authorized rollout; no local test should claim that external proof.

Run the deterministic desktop visual baseline with:

```powershell
cd frontend
$env:E2E_BACKEND_PORT='4102'; $env:E2E_FRONTEND_PORT='4175'
npx playwright test tests/showroom-editor-visual.spec.js --workers=1
```

The baselines cover populated 1280×720 and 1440×900 editor workspaces. Update
them only after a reviewed intentional visual change, using
`--update-snapshots` on the same Windows Chromium/SwiftShader environment.

For the broader local production-build editor quality suite, use:

```powershell
cd frontend
$env:PERF_DEBUG='1'
npx playwright test tests/showroom-v2-editor.spec.js tests/showroom-editor-ux.spec.js tests/showroom-editor-visual.spec.js --workers=1 --retries=0 --reporter=line
```

This exercises authoring, recovery, accessibility, keyboard workflow, preview,
revision history, and 1280×720/1440×900 visual states against the isolated E2E
database. It is engineering evidence only: headed checks on accepted physical
hardware and the real-user study remain required before making a desirability
claim.

## Transactional email (Resend, EMAIL_PROVIDER) — configured 2026-07-26

Release owner signed up for Resend (free tier) and provided an API key.
`EMAIL_PROVIDER=resend` + `RESEND_API_KEY` set on Render production and
staging; `FRONTEND_BASE_URL` fixed on production at the same time (see
above). No verified sending domain exists yet, so `RESEND_FROM_EMAIL` is
unset and defaults to Resend's shared sandbox address
`onboarding@resend.dev`.

**Confirmed live (not assumed):** Resend's sandbox domain restricts
delivery to only the Resend account's own verified email address — a real
registration attempt with any other recipient gets a 403
(`"You can only send testing emails to your own email address"`). Until a
real domain is verified in Resend and `RESEND_FROM_EMAIL` is set to an
address on it, **verification and password-reset emails are not delivered
to real customers** — only to the account owner's own inbox. Registration
and login are not blocked by this (`emailVerifiedAt` is advisory, not a
login gate), but "forgot password" is a dead end for anyone else until a
domain is verified.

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

### Direct upload fails before completion

`Direct upload failed` is the browser XMLHttpRequest network-error message;
an exposed HTTP failure instead includes its status. Inspect CSP, the R2 PUT
preflight and the signed request's issue/expiry times before changing CORS.
Do not log presigned URLs, cookies or storage credentials.

Production verification on 2026-10-15 found three unfinished
`GIAPHONG5.glb` sessions created before the VPS clock correction. A signed R2
read issued with the old 38-hour offset reproduced 403 `ExpiredRequest`, with
no `Access-Control-Allow-Origin` header; the browser can therefore surface
this as a generic network error. A fresh signed read returned 206 and the PUT
preflight returned 204, allowing the production origin and both `content-type`
and `if-none-match`. No CORS or CSP change was needed.

After verifying the host's external time reference, close the failed upload
dialog, reopen it and select the file again to obtain a fresh upload capability.
Do not reuse the expired signed URL. An isolated Chromium Admin smoke after
recovery uploaded a valid 472-byte GLB: R2 PUT 200, completion 200/COMPLETED,
Asset READY and no CSP violations. Public Worker read-back returned 206 with
the expected GLB header and declared length. The unlinked diagnostic model
`ops-upload-verification-20261015` is retained under the guarded cleanup policy;
the customer's 15,575,484-byte source file has not been retried. Leave the old
sessions to the approved reconciliation path below.

### Preview Worker V2 rollout

V2 is guarded by `PREVIEW_V2_ENABLED=false` by default. Before setting it to
`true`, run the reviewed release image against the target database:

```powershell
cd backend
npm run prisma:migrate:deploy
npm run preview:queue:migrate
npm run preview:queue:setup
```

  The same migration set includes `AssetPreviewJob.renderProfile`,
  `renderFingerprint`, `PreviewWorkerHeartbeat`, and `PreviewArtifactCleanup`; do not enable the V2
consumer against a database that has not applied the release migrations. The
worker records an `ASSET_V2` heartbeat every 15 seconds. Its enabled Compose
container checks the row every 30 seconds and becomes unhealthy after three
misses. Operators can make the same read-only check without starting work:

```powershell
cd backend
npm run preview:worker:health -- --worker=ASSET_V2 --max-age-seconds=45
npm run preview:v2:canary:verify -- --environment staging
```

The canary verifier is read-only: it checks the installed pg-boss schema, the
fresh `ASSET_V2` heartbeat, V3 preview audit, and queue counts in one JSON
record. Production requires `--environment production --allow-production-read`.
It exits nonzero for a missing/stale worker, unavailable queue, or audit
findings; it neither enables a flag nor enqueues, deletes, or backfills work.

On the production Compose host, run the two queue scripts from the
`preview-worker` release image, not the slim `migrate` image (which contains
Prisma but not `backend/scripts/`), and use `--no-deps` so the one-off command
does not recreate PostgreSQL:

```sh
docker compose -f compose.production.yaml run --rm --no-deps preview-worker node scripts/migratePreviewQueue.js
docker compose -f compose.production.yaml run --rm --no-deps preview-worker node scripts/setupPreviewQueues.js
```

`preview:queue:migrate` is the only approved pg-boss schema writer; the API
and worker use `migrate:false` and fail closed when the schema is missing. The
preview-worker image chooses the V2 consumer only when the flag is true. V2
reads source bytes from private storage into a disposable `/tmp` workspace and
only serves that workspace from localhost to Chromium. It never renders an R2
public URL. Keep one V2 consumer at concurrency one, retire the GitHub cron
before enabling it. V2 requires the authoritative `contentSha256` fingerprint
on every READY MODEL/HDR source; hash legacy sources before the preview
backfill, in reviewed bounded batches:

```powershell
cd backend
npm run preview:fingerprint-backfill -- --limit=25
npm run preview:fingerprint-backfill -- --execute --limit=25 --after-id=<last-asset-id>
npm run preview:backfill
```

The fingerprint command is dry-run by default; `--execute` streams and hashes
only READY MODEL/HDR records with a null fingerprint, then applies a
compare-and-swap update that also checks the key, size, and status. If a source
changes while hashing it is skipped and reported, never overwritten. Repeat
the dry-run until it reports no candidates, then submit preview backfill.
The Admin backfill endpoint also skips and reports legacy sources still missing
that fingerprint instead of returning a batch-wide `409`; validate those assets
or run the approved command above. An ETag is not a substitute for SHA-256.

The current V3 renderer stores a normalized, versioned profile on each queued
job. Its default selects an object-bounds camera and an automatic light/neutral/
dark studio backdrop based on model-material luminance. An authorized admin may
call `POST /api/admin/assets/:id/preview/regenerate` with an optional bounded
`renderProfile` (`THREE_QUARTER_LEFT`/`THREE_QUARTER_RIGHT` and
`STUDIO_LIGHT`/`STUDIO_NEUTRAL`/`STUDIO_DARK`); arbitrary camera coordinates,
visitor state, URLs, and renderer options are rejected. The profile fingerprint
is part of the immutable output key, so a policy change cannot overwrite an
older result. Inspect the profile and safe preview status through the normal
Admin asset response; do not use job IDs as an operational control plane. The
legacy V1 consumer rejects an override with `409` rather than silently ignoring
it; use default regeneration until V2 is canaried and enabled.

Do not claim the two-minute P95 target from configuration. Capture queue age,
render duration, success/retry/DLQ counts for a 10-preview/hour soak first.

If a local V2 worker reports `STORAGE_OPERATION_FAILED` on every private GET
immediately after rotating R2 keys, do not retry blindly. Development now
fails fast with `R2_CREDENTIAL_ENV_CONFLICT` when an inherited shell
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, or `R2_SESSION_TOKEN` disagrees
with `backend/.env`. Remove those stale exported variables and restart the
worker; do not print or paste either credential into logs.

### Assembled Showroom cover previews (feature-disabled)

`ShowroomPreviewJob` is an additive, fenced state record for generated
Showroom card images. It stores the published visual snapshot and immutable
dependency fingerprints; `Showroom.thumbnailAssetId` and gallery media remain
operator-controlled overrides. `SHOWROOM_PREVIEW_ENABLED=false` is the safe
default. Do not enable it merely by deploying the code.

After the database migration and the existing pg-boss setup have completed in
the target environment, first run a dry-run and review its exact eligibility
and skip counts plus the bounded candidate sample:

```powershell
cd backend
npm run showroom-preview:backfill -- --limit=25
```

The command never writes unless both `--execute --confirm` are present. Its
execute form also requires an explicit `--limit=1..200`; use the returned
`nextCursor` as `--cursor=<id>` to continue the next bounded page. It skips
manual thumbnail/gallery media, already-ready captures, and records without a
published snapshot separately, so no editorial image is regenerated.

Only after an explicitly approved production canary may an operator set
`SHOWROOM_PREVIEW_ENABLED=true`, start the `showroom-previews` Compose profile
(`showroom-preview-worker`), and submit a bounded batch:

```powershell
npm run showroom-preview:backfill -- --execute --confirm --limit=1
```

For an individual already-published Showroom, an authorized editor can use
**Generate image**. It only queues the immutable published snapshot, returns
safe state rather than a storage key/job id, and is audited as
`showroom.preview.generate`; it never captures a draft or replaces a manual
thumbnail.

The worker materializes MODEL/HDR dependencies to disposable `/tmp`
workspaces, serves them only through strict localhost file servers, renders a
16:9 WebP card image, and publishes only if the generation/attempt fence still
matches. It never renders a public R2 URL. Cover work is bounded to the first
two visible placements ordered by `displayOrder`, with shadow maps disabled and
an automatic geometry-bounds camera; the visitor renderer is not changed. A
timeout is recorded as
`SHOWROOM_PREVIEW_TIMEOUT`; worker logs include only duration and model/placement
counts for diagnosis, never asset URLs or credentials. Stop the worker, disable
the flag, and leave existing manual/gallery images untouched to roll back
exposure; do not delete generated objects during rollback.

### Raw R2 library inventory (read-only)

Use the raw R2 inventory before proposing any existing-object registration,
deduplication, archive, or deletion. It is evidence only: it creates no Asset
rows, makes no storage writes, and never authorizes deletion.

```powershell
cd backend
npm run asset:r2-library-manifest -- `
  --environment production `
  --allow-production-read `
  --output C:\secure-evidence\r2-library-manifest.json
```

The output must remain outside the repository and is create-only. The command
enumerates every managed R2 namespace, streams a SHA-256 for each object, and
requires the listed key/size plus HEAD ETag, content type, custom metadata, and
HTTP metadata to remain unchanged across the hash. It must run only while an
independently enforced bucket-wide mutation fence is held; the command itself
does not freeze credentials, Workers, provider writes, or existing presigned
PUTs. Any listing limit, missing metadata, or identity drift invalidates the
manifest and requires a fresh review rather than reuse of its digest.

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
npm run preview:cleanup -- --execute --confirm
```

  `preview:audit` is read-only. For V3 it also verifies the normalized composition
  fingerprint and immutable expected output key, so profile/key drift is reported
  before any cleanup decision. `preview:cleanup` defaults to dry-run; applying
  requires both `--execute --confirm` and rechecks relational and snapshot-JSON
  references in a serializable transaction. It creates a durable
  `PreviewArtifactCleanup` tombstone and removes the orphan Asset row before
  issuing R2 `DeleteObject`; a new relational reference therefore makes the
  transaction fail, while a storage error leaves a retryable tombstone instead
  of reopening the reference race. `public/previews/` is a system-only namespace
  and cannot be used through asset upload/admin key declarations. The V2 worker
  drains one bounded cleanup batch at boot and every six hours by default
  (`PREVIEW_CLEANUP_INTERVAL_MS`, clamped to 5 minutes–24 hours); maintenance
  errors are logged as safe codes and never stop rendering. Run and retain the
  dry-run JSON candidate list before a manual apply.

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
requiring approval. For the reader-first schema-v5 rollout, first deploy the
compatible backend and frontend with `SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION=4`;
their readers accept v5 while writes remain v4. After they are healthy, set the
variable to `5` and deploy/restart the backend. New or explicitly modernized
showrooms can then use `lightingConfig.sun.syncExterior` to link the key light
to the exterior sun; do not backfill that flag into existing showrooms because
it changes their visible exterior. Roll back by restoring compatible artifacts
and pinning writes to `4`; the writer keeps already-stored v5 rows at v5 while
preventing new v4 rows from being upgraded. Never delete or down-migrate
schema-v5 snapshots already stored.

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

### Showroom Editor placement matrix

The local production-build harness creates isolated 50, 200 and 500-placement
Showroom drafts, records canvas-ready time, long tasks, status-bar render
metrics, orbit frame intervals, browser/renderer/DPR context and network
totals, and attaches one JSON artifact per fixture. Run it serially:

```powershell
cd frontend
npm run build
$env:PERF_DEBUG="1"
$env:PERF_HEADED="1"
npx playwright test tests/performance.debug.spec.js `
  --grep "placement interaction performance" `
  --headed --workers=1 --retries=0 --reporter=line
```

The fixture sends the normal full-snapshot draft contract. Admin JSON is
therefore bounded at 1 MiB, which supports this heavy-scene envelope but is
not an upload route. Headless/SwiftShader results prove repeatability and
functional survival only; accept performance budgets only with the recorded
headed target-device renderer.

### Public Viewer streaming and 8 GB integrated-GPU evidence

The public Viewer has a separate cold/warm 50/200/500-placement benchmark. It
publishes disposable public fixtures containing multiple distinct model URLs,
records initial-region readiness, initial network bytes/assets, frame-interval
p95/p99, interaction long tasks, renderer memory buckets and browser renderer
errors, then attaches one JSON artifact per cold/warm fixture. It does not use
the Admin placement matrix as Viewer performance evidence. Run it serially on
the approved Chrome and Edge 8 GB RAM / integrated-GPU desktop, with streaming
explicitly enabled for the streaming rollout candidate:

```powershell
cd frontend
npm run build
$env:PERF_DEBUG="1"
$env:PERF_HEADED="1"
$env:VITE_SHOWROOM_STREAMING_ENABLED="true"
npx playwright test tests/performance.debug.spec.js `
  --grep "public viewer .*cold and warm performance" `
  --headed --workers=1 --retries=0 --reporter=line
```

For a reproducible software-renderer regression profile, omit `PERF_HEADED`
and set `PERF_SOFTWARE_RENDERING=1`. This profile is never acceptance evidence:
if Chromium cannot initialize WebGL and the Viewer enters Lite fallback, record
the renderer as unavailable rather than reporting frame-time results.

Headless/SwiftShader results prove functional survival only. For the accepted
headed browser and the candidate production-release artifact, record GPU/browser/driver,
screen resolution, cold and warm artifacts, context-loss/error count and the
telemetry aggregate. Accept the candidate only when it becomes interactive
after its initial region is ready, active-frame p95 is at most 33 ms, no
interaction long task exceeds 100 ms, and no renderer fallback was caused by a
non-WebGL load failure. Repeat the separately mandatory mobile evidence in the
release checklist; this desktop evidence does not replace it.

Roll out in two reversible steps: first publish only complete derivatives and
enable adaptive selection (the content recommendation can cap HIGH); then
enable Viewer streaming after the approved 8 GB device evidence. The isolated
staging API exists; verify its candidate frontend and dedicated asset origin
before using it for Viewer evidence. These Vite flags are global per artifact
rather than a percentage canary. Keep the previous immutable
artifact ready and roll back by rebuilding it or setting
`VITE_SHOWROOM_STREAMING_ENABLED=false`; do not delete source or derivative
assets. Viewer telemetry is allowlisted/aggregated only (`ready`, `degraded`,
tier, streaming progress, post-processing outcome, raycast and memory buckets)
and must never contain a showroom ID, asset URL or customer data.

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
a real mid-range Android device from 2023 or newer against the local release
candidate; CI is not evidence for physical-device GPU performance.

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

Production canary on 2026-08-28 verified the V2/V3 asset worker with a fresh
heartbeat, pg-boss schema, zero queue backlog and a clean V3 preview audit.
The VPS `preview-worker` is the automatic consumer; the legacy GitHub V1
workflow is disabled. Admin regeneration remains the manual path and enqueues
bounded work for that consumer rather than running Chromium in the API process.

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
units (the production canary is exactly one). Database scans stop at a hard
10,000-row ceiling; relation fanout and JSON snapshot bytes are bounded; exact
object/public probes use fixed concurrency and abort timed-out private HEADs. It deliberately
does not expose an apply command: append-only external approval/journaling,
upload quiescence/late-PUT proof, quarantine restore proof, and production
authorization are still mandatory blockers.

Manifest collection requires `SHOWROOM_ENVIRONMENT`, the deployed backend
revision (`RENDER_GIT_COMMIT` or `GIT_COMMIT_SHA`), and
`ASSET_WORKER_REVISION`. DB and storage identities are emitted only as SHA-256
fingerprints. Staging must use the separate `showroom-staging-assets` R2 bucket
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

`staging:read` invokes `smoke-read.js --environment=staging`. It rejects a
production-looking backend or Worker origin before any network request, requires
both origins to be plain HTTP(S) origins with an explicit staging/preview/test
hostname label, and bounds public and
authenticated requests to 15 seconds by default (`SMOKE_REQUEST_TIMEOUT_MS`
overrides that duration). Do not work around this guard by invoking the script
without its environment flag; use a separately named, explicitly approved
production read-only procedure when production evidence is required.

The isolated VPS staging API is healthy at `127.0.0.1:4100` and its Customer
capabilities are all false (verified 2026-10-15). Its existence does not prove a
matching frontend build, a usable staging hostname or a dedicated public asset
Worker. Verify those separately before using the scripts. Do not point these
commands at production or bypass their guard. For editor/runtime releases, run
the local full gate and accepted-device evidence first, perform the approved
production read-only health/critical-flow check, and retain the prior artifact
for rollback. For a Viewer-flag candidate, deploy an immutable production
artifact with the flag off before considering a separately verified activation.
Because the Viewer flags are build-time and global, a percentage or per-operator
production canary requires a future scoped runtime gate; it must not be claimed
from the current artifact switches.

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

## Adaptive showroom MODEL derivatives

Generation and adaptive selection are disabled by default. Independent controls:

- API enqueue: `ASSET_DERIVATIVE_ENQUEUE_ENABLED=true`.
- Dedicated consumer: `ASSET_DERIVATIVE_WORKER_ENABLED=true` with
  `npm run derivative:worker`; keep recipe-v1 concurrency at one per process.
- Viewer: build with `VITE_ADAPTIVE_SHOWROOM_QUALITY_ENABLED=true`. It still
  fails closed to HIGH unless both derivative tiers have complete active-recipe
  manifest coverage. With coverage, a manifest `contentRecommendation` caps
  the visitor's selected tier to the more conservative content/device tier;
  it is not an operator override.

Run from `backend/`:

```powershell
npm run derivative:backfill -- --limit=25
npm run derivative:backfill -- --execute --limit=25 --after-id=<id>
npm run derivative:report
npm run derivative:orphan-inventory
```

Backfill is dry-run unless `--execute` is explicit and batches are capped at
250. Orphan inventory is bounded, marks findings `deletionBlocked`, and never
deletes R2 objects. Staging order is migrate -> deploy worker disabled ->
dry-run/report -> enable worker -> one-asset execute -> verify object provenance,
private checksum and public checksum -> inspect job/audit events -> expand.

Pause by disabling/stopping only the derivative worker. Roll back the viewer by
rebuilding with its flag false; disable enqueue and worker independently. Keep
originals, READY outputs and orphan evidence. Alert on oldest PENDING age,
expired leases/reclaims, terminal failure by bounded code/tier/recipe,
compression/coverage, viewer selection/fallback, scene preparation, p95 renderer
downgrade and WebGL context loss. Never attach raw URLs, tokens, hashes or user
data. Repository configuration is not evidence that a provider worker,
dashboard, staging backfill or production flag has been provisioned.
