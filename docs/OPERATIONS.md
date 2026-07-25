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
- Session: `SESSION_COOKIE_*`, `CSRF_COOKIE_NAME`. Cross-site Vercel/Render
  requires `SESSION_COOKIE_SAMESITE=none` and Secure cookies.
- Storage: `STORAGE_PROVIDER`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`,
  `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BASE_URL`.
- Asset limits and preview: `ASSET_MAX_*`, `PREVIEW_TOKEN_TTL_DAYS`,
  `PREVIEW_WORKER_*`, `PREVIEW_RENDER_TIMEOUT_MS`, `PREVIEW_STORAGE_ORIGIN`.
- Account rollout: `CUSTOMER_REGISTRATION_ENABLED`,
  `ACCOUNT_PROFILE_ENABLED`, `PROFILE_AVATAR_ENABLED`,
  `ACCOUNT_LIBRARY_ENABLED`, `ACCOUNT_HISTORY_ENABLED`; all default false.
- Monitoring: `SENTRY_*`, `VITE_SENTRY_*`, `LOG_LEVEL`.

## Health and release

- `GET /api/live`: process liveness; no external dependency.
- `GET /api/ready`: database readiness; storage degradation does not remove the
  process from service.
- `GET /api/health`: operator detail including dependencies; do not use it as a
  liveness restart trigger.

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

The root `npm run release:verify` refuses non-local databases, creates a
disposable database, checks tracked-file/secret safety, live dependency audits,
schema/migrations, backend and Worker tests, frontend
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

`scripts/dependency-audit-policy.json` is the machine-readable reachability
inventory for backend, frontend, and asset Worker npm advisories. The release
gate re-runs both tracked source commands in every workspace. Runtime
high/critical findings must carry a temporary exception with owner, mitigation,
and unexpired date; unclassified, stale, or still-pending remediation entries
fail closed. Development-only findings remain separately reported.

The backend pins every transitive Sharp edge to the direct patched Sharp line
through npm's documented `$sharp` override reference:
https://docs.npmjs.com/files/package.json/#overrides. Do not remove that
override until `ndarray-pixels` declares a non-vulnerable compatible range.
After any GLTF/image dependency change, run the dependency-tree assertion and
the embedded PNG/JPEG GLB corpus in `backend/test/gltfDependencySecurity.test.js`.

## Deployment sequence

1. Review the diff and run `npm run release:verify` on an isolated local DB.
2. Back up the target database and prove restore into a disposable database.
3. Render runs the API service's `npm run prisma:migrate:deploy` as its
   `preDeployCommand` before starting the new release. A failed migration must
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

Repository hosting references currently name Vercel for frontend, Render for API
and preview worker, PostgreSQL, and Cloudflare Worker/R2. Do not infer that those
provider settings match the repository.

## Asset and preview operations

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

## External smoke and rollback

Root scripts:

```powershell
npm run staging:read
npm run staging:account
npm run staging:write
```

External writes, migrations, backfills, R2 repair, push/deploy, and final GO need
explicit authorization. Rollback application code independently from additive
schema where possible; do not drop new tables or data during an emergency code
rollback.
For Product 3D rollback, deploy the previous artifact and set
`ASSET_PUBLIC_ENFORCEMENT=false`; retain additive availability/complexity metadata
and the Environment catalog. Do not roll back by deleting verification records.
