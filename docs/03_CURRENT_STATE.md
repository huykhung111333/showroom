# Current State

Last consolidated: 2026-07-09.

## Maturity Snapshot

The repository is a working production-oriented MVP with a substantial V2
editor/viewer feature set. The codebase has backend integration tests,
frontend unit tests, Playwright smoke/E2E tests, Worker tests, and a root
release verification script.

The account system (`docs/08_ACCOUNT_SYSTEM_SPEC.md`) and the publish-approval
workflow (`docs/10_PUBLISH_APPROVAL_SPEC.md`) are implemented, merged to
`main`, and deployed to production as of 2026-07-09 (PR #8): legacy JWT/env
admin auth no longer exists in the runtime.

Production readiness is still blocked mostly by external operations and asset
quality: backup/restore ownership, monitoring, R2 state, asset optimization,
supported-device decisions, and the account-system gaps tracked below (MFA/SSO,
forced password change on temporary passwords).

## Verified Implemented Capabilities

Core platform:

- Public website and product routes.
- V1 product showroom with variants, HDR environments, hotspots, guided tour,
  screenshot, fullscreen, share URL, loading/error fallback.
- Admin dashboard for products, environments, assets, uploads, audit events,
  showrooms, and room templates.
- Assets, environments, and audit events have dense desktop Admin catalog
  screens with shared search/filter idioms, compact tables, modal editing, and
  icon-first row actions.
- PostgreSQL schema and migrations via Prisma 7.
- Asset table, local/R2 provider abstraction, validation lifecycle, and direct
  R2 upload pipeline.
- Async preview-job pipeline for MODEL/HDR assets with IMAGE preview outputs.
- Cloudflare Worker with public allowlist prefixes and Range support.
- Request IDs, safe error mapping, graceful shutdown, optional Sentry.
- Session-cookie + bcrypt Admin login with CSRF protection, user/organization
  permissions, and audit attribution. Users created with a temporary password
  get `status=PENDING_PASSWORD_CHANGE`, which blocks every other admin API
  (`POST /api/admin/auth/change-password` is the only way out) until they set
  their own password; the Admin shell forces this screen before showing
  anything else.
- User and Organization management (`/admin/users`, `/admin/organizations`):
  `SYSTEM_ADMIN` creates organizations, system users, and org users with
  system-role assignment; `ORG_ADMIN` manages users within its own org only.
  Org-scoped authorization guards Product/Showroom/Asset list/detail/mutation
  routes; shared/system resources are readable but not mutable by org actors.
- Publish-approval workflow (`docs/10_PUBLISH_APPROVAL_SPEC.md`): org content
  under `publishPolicy=REQUIRE_APPROVAL` routes `ORG_EDITOR` through
  submit/approve/reject/cancel instead of direct publish; `ORG_ADMIN`/
  `SYSTEM_ADMIN` retain direct publish plus an override-publish escape hatch.
  Shared/system content and `DIRECT`-policy orgs are unaffected.
- API and Admin rate limiting.
- Preview token expiry and rotation.
- Frontend route/vendor chunk splitting and gzip chunk-size gate.

Product Visual Editor:

- Draft creation, debounced autosave, validation, publish, revert, and
  duplication endpoints.
- Live R3F model/environment preview and visual settings.
- Model asset assignment and upload workflow.
- Automatic preview job enqueue for READY MODEL/HDR uploads, plus manual
  regenerate/backfill admin flows.
- Color and material variant CRUD with default variant selection and publish
  synchronization.
- Hotspot placement/editing with preview camera support.
- Guided-tour editing and camera capture foundation.
- Intro Animation panel with Dolly In, Arc Reveal, Rise, and Zoom Burst
  presets; duration, delay, easing, intensity, height, and direction controls.
- Public viewer intro playback, replay in editor Preview mode, interruption on
  camera interaction, and zoom coordination during playback.

Showroom V2:

- Full-screen Admin editor route.
- Scene hierarchy, product library, placement selection, TransformControls,
  undo/redo, complete snapshot save.
- Working-copy editing for published/unlisted showrooms.
- Space types: `INFINITE_STUDIO`, `BOUNDED_ROOM`, `TEMPLATE`.
- Room settings, spawn point editing, preview FPS parity, collision defaults.
- A placement can be marked `isRoomShell` ("Room shell" role) so a real 3D
  model provides a Bounded room's own walls/floor; `roomConfig.floorVisible`
  and `wallsVisible` independently hide the generic floor/wall meshes without
  changing walking-collision bounds, which stay driven by width/depth. Publish
  validation rejects more than one Room shell placement per showroom.
- A placement's auto-detected bounding box (used for the editor selection
  outline and the invisible click/hover area) can be overridden per placement
  via `placement.overrides.boundsOverride` when a model's file contains hidden
  geometry that inflates the auto-computed size.
- IMAGE assets can be added as Showroom V2 placements without a schema change:
  they render as textured planes, stay decoration-only, save/reload through the
  normal placement snapshot, publish to the public viewer, and never enter the
  GLTF instancing path.
- Infinite studio's visitor radius is visualized in the editor as a
  circle/square outline on the floor (toggles with the Grid button) and its
  shape is configurable via `roomConfig.visitorShape` (`square` default,
  `circle` optional). Actual visitor movement collision
  (`clampPositionToMovementBounds`) matches the chosen shape; waypoint
  out-of-bounds validation keeps using the existing rectangular
  approximation.
- Per-placement overrides for environment, color, material, hotspots, tour, and
  intro behavior.
- Backend publish validation (including HDR environment readiness) and
  transactional draft publish.
- Showroom lifecycle transitions via `POST /api/admin/showrooms/:id/status`
  (unpublish/unlist/relist/archive/restore-to-draft) with an enforced allow-list.
- Admin asset and environment surfaces show generated preview images when
  available.
- Asset uploads from Admin write new flat keys under `models/`,
  `environments/`, or `images/`; existing `products/` assets remain visible in
  the catalog.
- Environment Admin editing treats environments as configurations linked to
  READY HDR Assets and warns on missing, unlinked, or non-ready HDR sources.
- Showroom V2 supports invisible ceiling lights in `lightingConfig` with
  editor-only helpers for panel lights and spotlights.
- Audit Admin browsing requests up to 100 rows per page and keeps the page
  shell fixed while only the log table scrolls.
- Public V2 listing and viewer.
- Pointer-lock flow, product hover/click, V1 modal handoff, share button, empty
  showroom state.
- Local GLB import foundation with IndexedDB repository, validation,
  Object URL cleanup, promotion saga, save preflight, and retry state.
- Editor UX hardening through Phase 5 of the editor UX task plan.

The multi-product showroom editor/viewer, Product Visual Editor, Admin catalog
hardening, and Image Placement changes are implemented in the current checkout.
As of 2026-07-08, the local root release gate passes from this checkout.

## Current Verification Commands

Root gate:

```powershell
npm run release:verify
```

Targeted gates:

```powershell
cd backend
npm test

cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

cd ../workers/asset-proxy
npm test
```

Release verification refuses unsafe database targets and uses local/test
resources. It is not a deployment command.

## Deployment Facts Known From The Repository

Current documented hosting targets:

| Service | Value |
| --- | --- |
| Frontend | `https://showroom-rho-inky.vercel.app/` |
| Backend | `https://showroom-api-gzdy.onrender.com` |
| Asset Worker | `https://showroom-production-assets.huykhug98.workers.dev` |
| R2 bucket | `showroom-production-assets` |
| Vercel project ID | `prj_jh97ouMhcrhLA5YxgfRMLYj5lggl` |

External configuration values are not trusted merely because these names are in
docs. Always verify provider dashboards and secrets before production work.

## Known Important Corrections From The Audit

These older statements were found in historical docs and are no longer
canonical:

- "Admin uses shared `x-admin-api-key` in localStorage" and "Admin uses JWT
  Bearer tokens" are outdated for non-test environments. Current code uses
  httpOnly session cookies plus CSRF tokens.
- "No rate limiting exists" is outdated. Backend has general and admin
  `express-rate-limit` middleware.
- "Worker blocks private prefixes with a denylist" is outdated. Worker now uses
  explicit allowed prefixes.
- "Preview tokens have no expiry" is outdated. Draft tokens have expiry and a
  rotation endpoint.
- "V2 viewer chunk is unsplit and preserveDrawingBuffer is always true" is
  outdated for the normal V2 viewer. The V2 viewer defaults the flag to false,
  while capture-specific flows can opt in.
- "Public V2 viewer has a mobile guard" is outdated/was never accurate: the
  `.v2-mobile-guard` CSS rules exist in `frontend/src/index.css` but no JSX
  anywhere renders that class - confirmed no mobile-blocking behavior is
  actually wired up. Consistent with the existing documented non-goal ("No
  mobile Showroom V2 viewer controls yet").
- "V2 viewer injects dynamic `og:` social metadata" is outdated/was never
  accurate: repo-wide grep found no code anywhere sets `og:`/Twitter meta
  tags. `ShowroomV2Viewer` only sets `document.title`. Found while fixing
  `frontend/tests/showroom-v2-viewer.spec.js`, which asserted an `og:title`
  tag that has never existed in the current implementation.
- The Showroom V2 viewer's collision-toggle button (`.v2-collision-btn`)
  referenced in a click-guard selector
  (`ShowroomV2Viewer.jsx`'s `clickViewer`) has no corresponding rendered
  button - the feature was removed from the UI at some point but the guard
  reference and an e2e assertion for it were left behind. Found and removed
  from `showroom-v2-viewer.spec.js` during the same investigation.

## Current Risks That Are Real

- Production provider configuration, backups, restore owner, alerting, and
  release ownership still require manual confirmation.
- Large source assets remain a likely user-facing performance risk until real
  production assets are verified and optimized.
- Legacy `Product.modelUrl` and `Environment.hdrUrl` columns remain for rollout
  safety and must not be removed without a fresh migration decision.
- Admin auth now has real accounts, org-scoped roles, session revocation, and
  audit attribution, but still lacks MFA, SSO, and email invite/reset.
- SPA-generated social metadata requires JavaScript; non-JS crawlers need SSR
  or edge rendering to see it.
- Visual regression and full WebGL CI coverage remain limited.
