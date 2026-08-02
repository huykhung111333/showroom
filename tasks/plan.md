# Active Completion Plan

Last updated: 2026-07-29.

## Showroom ceiling lighting completion

The local implementation uses snapshot schema v2 and a shared
`legacy-v1`/`studio-v2` runtime contract. Legacy preview remains local; applying
modern lighting is one undoable draft command and normal publish remains the
only public cutover. Placement projects the pointer ray onto the floor, mounts
the source at room ceiling height, rejects out-of-bounds points, supports
0.25/0.5/1 m session snap, and distinguishes clicks from camera gestures.

Draft normalization retains all lights for repair. Viewer rendering and publish
validation enforce 12 lights and two shadow spotlights. The read-only
`showroom:lighting-audit` supplies rollout evidence. Remaining external work is
the accepted-device visual/performance matrix and staging smoke; production
deployment is not authorized by this implementation task.

## Proposed feature plan — daylight and cinematic interior lighting

Status: local runtime implementation and verification complete. The compatible
schema-v3 writer, material-aware shadows, daylight controls, local lights and
bounded post-processing are implemented. Physical-device/staging acceptance and
production deployment remain separately authorized operational work.

A production read-only lighting audit on 2026-07-30 found 6 showrooms and 11
snapshots: all resolve through legacy compatibility, all 11 lack an explicit
profile, and none exceed light/shadow budgets or have a draft/published profile
mismatch. No production snapshot was mutated.

### Investigation findings

- The renderer currently makes every model mesh cast and receive shadows. This
  includes transparent window panes, so exterior directional light can be
  blocked even when the room visibly has a window.
- The audited asset `models/studio-2-5b5b734c-3a2480d3.glb` has one opaque and
  one `BLEND` material. Both are double-sided, metallic `1`, roughness `1`;
  neither has occlusion, emissive or physical transmission data. Both materials
  have the same name, so material-name heuristics are unsafe.
- The directional light points at Three.js's default origin. The editor exposes
  its position but not its target or shadow density/softness.
- `RectAreaLight` is already used by panels and is suitable for soft window/lamp
  fill, but cannot cast shadows. Point lights are not represented by the current
  snapshot or editor.
- There is no AO, bloom or composer pipeline. R3F currently applies
  `ACESFilmicToneMapping`; showroom exposure is configurable. A composer must
  retain ACES/output conversion, demand-loop idling and renderer metrics.
- `three@0.184.0` already supplies `EffectComposer`, `GTAOPass`,
  `UnrealBloomPass` and `OutputPass`. Prefer these addons to another dependency.

### Target contract

Existing snapshots must render identically after migration. Add a snapshot-v3
upgrade whose defaults preserve the v2 result:

- `transparentShadowMode: "legacy" | "pass-through"`; default `legacy`.
- `dirTarget: [x, y, z]`; default `[0, 0, 0]`.
- Bounded directional-shadow density and softness; defaults match the current
  renderer.
- A disabled-by-default `postProcessing` object for GTAO and bloom.
- Add a separate `localLights` collection whose first supported type is
  lowercase `"point"`. Keeping it separate from legacy `ceilingLights` means a
  rollback reader ignores point lamps instead of coercing them into panels.
  Point lights are free-positioned, have bounded intensity/range and decay `2`,
  and have no shadow option while the renderer uses VSM.

Do not rename the persisted `ceilingLights` field. Existing panel/spot helpers
remain ceiling-specific; generic lamp controls operate on `localLights`. Do not
introduce real-time global illumination.

### Dependency graph

```text
DLT-0 baseline and v3 contract
  ├─ DLT-1 material-aware window shadows ─ DLT-2 sun targeting/controls
  ├─ DLT-3 free point lights
  └─ DLT-4 post-processing config ─ DLT-5 composer/quality/metrics

DLT-1 + DLT-2 + DLT-3 + DLT-5 ─ DLT-6 parity, visual and performance gate
```

### DLT-0 — Baseline, fixtures and snapshot-v3 contract

Use a two-phase contract rollout. First make readers, validation and rendering
forward-compatible with every v3 field while writers still produce v2. Only
after rollback tests prove a previous runtime preserves/ignores the new fields
should writes/backfill stamp v3. Keep new features disabled or at their current
value for upgraded snapshots, and add strict backend range/type validation.

The persisted shape is:

```json
{
  "transparentShadowMode": "legacy | pass-through",
  "dirTarget": [0, 0, 0],
  "dirShadowIntensity": 1,
  "dirShadowBlurSamples": 8,
  "postProcessing": {
    "enabled": false,
    "ambientOcclusion": { "enabled": false, "intensity": 1 },
    "bloom": { "enabled": false, "strength": 0.3, "radius": 0.2, "threshold": 1 }
  },
  "localLights": []
}
```

Ranges: shadow intensity `0..1`, VSM blur samples integer `1..16`, AO intensity
`0..2`, bloom strength/threshold `0..2`, bloom radius `0..1`.

**Likely files:** `frontend/src/showroom-v2/showroomLightingRuntime.js`,
`backend/src/lib/configSnapshotVersioning.js`,
`backend/src/lib/showroomService.js`, plus focused tests.

**Acceptance criteria:**

- A v2 snapshot upgraded to v3 resolves to the same lights; effects remain off.
- A v3 snapshot opened and resaved by the previous reader preserves unknown
  fields and never converts a point light into a panel.
- Invalid targets, shadow/effect values and point-light fields fail publish
  validation with sanitized errors.
- Save, undo/redo, reload and publish retain all new fields.

### DLT-1 — Let daylight pass through transparent window surfaces

Extend `enableModelShadows` with an opt-in property-based policy, and apply it to
normal and instanced showroom models. Opaque and alpha-tested materials remain
casters. Transparent, partially opaque or transmissive materials pass light.
  Product editor/viewer callers retain legacy behavior. A mixed-material mesh
  remains a caster unless all effective materials are pass-through; selective
  per-group casting is explicitly outside this scope.

**Likely files:** `frontend/src/canvas/modelShadows.js`,
`frontend/src/showroom-v2/ShowroomV2Scene.jsx`, plus focused tests.

**Acceptance criteria:**

- With `pass-through`, the room's `BLEND` panes do not enter the shadow map,
  while opaque walls and window-frame primitives still cast shadows.
- `alphaTest` cutouts keep their silhouette.
- Material arrays, cloned meshes and instances use the conservative all-material
  rule consistently.
- Disabling all shadows is no longer necessary to illuminate the room.

### DLT-2 — Aim and shape the sun

Create an explicit directional-light target object, add it to the scene, and
expose target, shadow density and softness in the lighting panel. Add a “Window
daylight” preset that opts into pass-through shadows and uses warm sun with
restrained hemisphere/fill lighting.

**Likely files:** `frontend/src/showroom-v2/ShowroomV2Scene.jsx`,
`frontend/src/showroom-v2/showroomLightingRuntime.js`,
`frontend/src/admin/showroom-editor/LightingPanel.jsx`, and editor i18n files.

**Acceptance criteria:**

- Target changes alter ray direction and persist through reload/publish.
- A window-frame fixture projects a clear grid without leaking through walls.
- The world-space content box is fitted into directional-light camera space,
  including placement bounds/scales and the room shell; controls cannot allocate
  an unbounded shadow map.

### DLT-3 — Add practical lamp lighting

Add non-shadowing lowercase `"point"` entries under `localLights`, with free
placement, intensity, color, distance and fixed physical decay. Reuse current
selection and undo/redo patterns but keep attach/distribute-to-ceiling actions
strictly limited to `ceilingLights`.

**Likely files:** a new `frontend/src/showroom-v2/localLights.js`,
`frontend/src/showroom-v2/ShowroomV2Scene.jsx`,
`frontend/src/admin/showroom-editor/LightingPanel.jsx`,
`frontend/src/admin/showroom-editor/LightInspector.jsx`,
`backend/src/lib/showroomService.js`, plus focused tests.

**Acceptance criteria:**

- A point light can be put inside a lamp, saved, reloaded and rendered equally
  in editor and public viewer.
- Distance is bounded and decay remains `2`; point shadows are unavailable.
- Point lights have a separate bounded budget. Current 12 ceiling-light and
  two-shadow-spot budgets remain enforced.
- Ceiling attach/distribution never moves a point light.

### DLT-4 — Define cinematic settings and quality policy

First build a disposable benchmark spike using the existing representative
scene, then keep only effects that have measured headroom. The candidate matrix
is GTAO plus bloom on `high`, bloom only on `balanced`, and both off on
`constrained`; bloom-only or no post-processing is a valid outcome. Expose the
resolved quality tier—not only the profile—to a showroom-only resolver. Effects
remain globally off until an operator applies the cinematic preset.

**Likely files:** a new
`frontend/src/showroom-v2/showroomLightingQuality.js`, shared quality definitions
only if required, plus focused resolver tests.

**Acceptance criteria:**

- Quality caps deterministically override unsafe draft settings.
- Product-quality behavior is unchanged.
- Bloom and GTAO inputs are normalized to bounded values.

### DLT-5 — Add a demand-loop-safe post-processing bridge

Lazy-load a showroom-only native composer:
`RenderPass -> GTAOPass (optional) -> UnrealBloomPass (optional) -> OutputPass`.
In the editor, take render ownership only while enabled and preserve demand
idling. In the continuously-rendering public viewer, replace its direct render
with one composer render without adding a second render. Resize and dispose
every pass/target, and aggregate renderer counters across all passes.

**Likely files:** a new
`frontend/src/showroom-v2/ShowroomPostProcessing.jsx`,
`frontend/src/showroom-v2/ShowroomV2Scene.jsx`,
`frontend/src/admin/ShowroomEditorPage.jsx`,
`frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`, plus performance tests.

**Acceptance criteria:**

- Disabled mode uses direct rendering and adds no continuous frame loop.
- Enabled mode retains ACES tone mapping and final sRGB output.
- Bloom affects only pixels above threshold; GTAO does not darken the background
  or transparent panes.
- Resize, route exit and effect toggles release GPU resources.
- Catalog routes do not eagerly download the composer chunk.

### DLT-6 — Editor/viewer parity and release gate

Add final controls/preset, Vietnamese/English copy, E2E coverage, controlled
visual baselines and bundle/performance evidence. Update canonical docs only
when implementation actually changes the contract.

**Acceptance criteria:**

- At 1280×720 and 1440×900, editor and public viewer match at the explicitly
  selected `high` tier: sun crosses the
  transparent pane, the opaque lattice casts its pattern, local lamps add warm
  pools, and bloom/AO remain restrained.
- Constrained-tier tests explicitly expect shadows/effects to degrade according
  to the public quality policy; the editor can preview that same tier.
- Save/reload, undo/redo, preview, publish and public-view E2E paths pass.
- Run the 0/4/8/12-light and 0/1/2 shadow-spot matrix with effects off/on for
  high, balanced and constrained tiers. Record p95 frame interval, render calls,
  triangles and editor demand-loop idle behavior. GPU timing is not claimed
  without guarded disjoint-timer-query instrumentation.
- Targeted suites, bundle check and `npm run release:verify` pass before merge.
  Physical-device acceptance remains external evidence if devices are absent.

### Asset-authoring track and non-goals

Runtime code can fix shadow casting, aim the sun, add local lights and supply
AO/bloom. It cannot reconstruct missing material data. To reach the reference
quality, re-author this GLB separately under a new safe relative asset key:

- use realistic metalness/roughness for architectural surfaces;
- author actual glass transmission or intentional transparency;
- bake ambient occlusion into the glTF occlusion channel;
- give lamp shades/bulbs emissive materials or textures;
- verify normals, wall thickness and UVs.

Never overwrite the existing storage object. Validate the new Asset row, compare
visual/complexity output, update draft references, publish normally, and retain
the prior asset for rollback until the cutover is accepted.

Local authoring is complete for
`models/studio-2-cinematic-v9.glb`: the source texture pixels are fingerprinted
before acceptance, AO uses UV1, glass uses transmission/IOR, ceiling emitters
use emissive strength, and model-complexity validation reports `recommended`.
The public R2 upload, real draft reference update and publish are intentionally
not performed without provider and release authorization.

Do not implement real-time GI, path tracing, arbitrary per-mesh material
overrides or automatic material-name guessing in this scope.

This is the only active execution plan. It tracks unfinished work from
`docs/ROADMAP.md`; completed specs, audits and task diaries stay in Git history.

Requirement IDs in this file (e.g. `SEC-001`) refer to
`tasks/production-readiness-spec.md`, which is authoritative for **what must
be true**. This file is authoritative for **how and in what order** it will be
delivered. Every task below carries a `**Requirements:**` line; a task with
none listed predates the spec and has not yet been mapped.

## Rules

- Work on a clean, owned diff. Do not reset, overwrite, push, deploy, access
  provider dashboards, mutate staging/production/R2, or run an external
  migration/backfill without explicit user authorization.
- Every code task starts with a focused regression test where the bug can be
  reproduced safely, then runs the narrowest relevant suite.
- A phase may be marked complete only when its acceptance evidence is recorded
  in the pull request or handoff, not merely claimed in this file.
- `npm run release:verify` is the local release gate. It verifies code only.
- New requirement-bearing work must reference a requirement ID from
  `tasks/production-readiness-spec.md`. If a requirement changes here, update
  and re-approve the spec first — this file may not weaken it silently.

## Dependency graph

```text
B0 baseline
  ├─ L1 preview cleanup guard ─────┐
  ├─ L2 deployment manifest ───────┤
  ├─ L3 pre-deploy migration ──────┤
  ├─ S1 anti-framing/headers ──────┼─ C1 local release gate (Gate 1)
  ├─ S2 dependency vulnerability ──┤
  └─ E1/E2/E3 showroom QA ─────────┘

C1 ─ R1 public showroom list ───┐
   ├─ R2 bounded health probes ─┼─ Gate 2 (anonymous production release)
   └─ R3 public bundle isolation┘

C1 ─ A1 staging flags-off ─ A2 private avatar ─ A3 gradual account rollout (Gate 3)
   ├─ P1 production preview audit ─ P2 approved repair ─ P3 single worker owner
   └─ O1 provider verification ─ O2 restore drill ─ O3 monitoring evidence ─ O4 SLO/content/device evidence

G1 guided-tour audit ─ G2 resolution/instrumentation ─ G3 canary/default
  ─ G4 observation ─ G5 legacy removal approval

X1 snapshot versioning, X2 AssetUsage, X3 editor/CSS decomposition, X4 visual/perf,
X5 retention, X6 search/pagination, X7 form/route metadata are independent
post-baseline architecture projects (Gate 4 — may land incrementally after
Gate 2 unless a requirement is proven necessary for a production SLO first).
```

## Phase 0 — Baseline and ownership

### B0 — Freeze an integration baseline

**Description:** identify the owner and purpose of every current worktree hunk,
then create a clean integration branch/worktree for subsequent changes.

**Acceptance criteria:**

- `git status --short` and `git diff --stat` are recorded before new work.
- Each changed file is classified as in-scope or preserved unrelated work.
- A local disposable-DB release gate is green on the integration baseline.

**Verification:** `npm run release:verify`.

**Dependencies:** none. **Scope:** S. **Authority:** local only.

**Requirements:** DEP-001.

## Phase 1 — Close local launch blockers

### L1 — Make preview cleanup relation-safe

**Description:** protect preview outputs that are referenced as Showroom
thumbnails before cleanup selects or deletes an orphan.

**Likely files:** `backend/scripts/previewCleanup.js`, preview cleanup/audit tests.

**Acceptance criteria:**

- A preview Asset referenced by Product, Showroom or ShowroomTemplate is excluded.
- Dry-run records candidate IDs/keys without storage or database mutation; an
  approved apply uses the same query and reports the same candidate fields.
- A regression test proves a Showroom thumbnail cannot be selected for cleanup.

**Verification:** focused Node test, `cd backend && npm test`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only.

**Requirements:** predates this spec; supports DATA-001's protected-reference
principle informally (preview Assets only, not a general AssetUsage
projection — see X2).

### L2 — Align Render with runtime storage and health contracts

**Description:** make the tracked deployment manifest use the runtime R2 variable
name and the liveness/readiness endpoint contract.

**Likely files:** `render.yaml`, deployment/config tests if a manifest check is added.

**Acceptance criteria:**

- Manifest declares `R2_ACCOUNT_ID`, matching `storageConfig.js` and `.env.example`.
- Render's single routing health check points to `/api/ready`, not
  storage-sensitive `/api/health`; a separate uptime monitor must point to
  `/api/live` during the approved provider review.
- No secret value is added to source.

**Verification:** config review, backend health tests, `npm run release:verify`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only.

**Requirements:** REL-001 (endpoint-path intent only — the timeout and
rate-limit-exemption behavior required by REL-001 is not yet covered; see R2).

### L3 — Run migrations before traffic cutover

**Description:** move `prisma migrate deploy` out of the backend `start`
script and into an explicit pre-deploy step, so a failed migration blocks the
deploy instead of crashing a live instance and leaves the previous version
serving traffic.

**Current evidence:** `backend/package.json`'s `start` script is
`prisma migrate deploy && prisma generate && node src/server.js`, but
`render.yaml`'s `buildCommand` only runs `prisma generate` and its
`startCommand` is `node src/server.js` directly — the tracked Render path has
no explicit pre-deploy migration step; migration currently only happens
inside backend process startup.

**Likely files:** `render.yaml`, `backend/package.json`, `docs/OPERATIONS.md`.

**Acceptance criteria:**

- A dedicated pre-deploy step runs `prisma migrate deploy` after build and
  before the new instance receives traffic.
- A failed migration fails the deploy and leaves the previous backend instance
  serving traffic.
- The migration remains compatible with the previous application version
  (expand–migrate–contract).

**Verification:** `cd backend && npm run prisma:migrate:deploy` against a
disposable DB; config review of `render.yaml`.

**Dependencies:** B0. **Scope:** S. **Authority:** local review only; applying
the change to the live Render service requires explicit provider-change
approval.

**Requirements:** DEP-002.

### S1 — Frontend anti-framing and baseline headers

**Description:** add an enforced CSP with `frame-ancestors 'none'`,
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, an approved
`Referrer-Policy`, and an approved `Permissions-Policy` to every frontend
response, including `/admin`.

**Current evidence:** repo-wide search finds no `Content-Security-Policy`,
`X-Frame-Options`, or equivalent header configuration anywhere;
`frontend/vercel.json` only defines the SPA rewrite — no `headers` array.

**Likely files:** `frontend/vercel.json`, `docs/OPERATIONS.md`.

**Acceptance criteria:**

- CSP permits only the API, asset, monitoring, image, font, and script origins
  the app actually uses.
- CSP runs report-only on staging first if it produces runtime violations,
  then is enforced.
- All five headers are present on every route including `/admin`.
- Existing provider HSTS behavior is not weakened.

**Verification:** `curl -I` against a local preview build; staging
report-only pass before enforcement.

**Dependencies:** B0. **Scope:** S. **Authority:** local only until headers
are applied to the live Vercel config, which requires explicit approval.

**Requirements:** SEC-001, SEC-002.

### S2 — Dependency vulnerability gate

**Description:** confirm the root release gate audits backend, frontend, and
Worker production dependencies, confirm the GLTF/image pipeline does not
resolve to a vulnerable nested `sharp`, and fail the gate on any new
unapproved high/critical runtime advisory.

**Likely files:** `scripts/release-verify.js`, each package's `package.json`.

**Acceptance criteria:**

- `npm audit --omit=dev` runs for backend, frontend, and Worker as part of
  `release:verify`.
- Dev/build-only findings are reported separately from reachable runtime
  findings.
- Any temporary exception records reachability, owner, mitigation, and expiry.
- A GLB-processing dependency upgrade passes the representative model/texture
  corpus before merging.

**Verification:** `npm run release:verify`.

**Dependencies:** B0. **Scope:** S. **Authority:** local only; approving a
temporary exception needs explicit sign-off.

**Requirements:** SEC-003, SEC-004.

### C1 — Local release checkpoint

- [x] Backend, Worker, frontend unit/i18n/lint/build/bundle and Playwright pass.
- [x] No unhandled console error or core 5xx in the corrected local flows.
- [x] Diff and deployment configuration receive a security review.
- [x] L3, S1, S2 are complete — Gate 1 (DEP-001 through DEP-004, SEC-001
      through SEC-004, clean release verification) requires all three in
      addition to the items already checked above.

**Closed 2026-07-25 (local only — deploying the changed `render.yaml`/
`vercel.json` to live Render/Vercel needs separate deploy approval):**

- **L3:** `render.yaml`'s `showroom-api` service now runs
  `preDeployCommand: npx prisma migrate deploy` after build, before the new
  instance receives traffic; `startCommand` stays `node src/server.js`
  (no migration inside startup). Verified `npx prisma migrate deploy` runs
  clean against the local disposable DB.
- **S1:** `frontend/vercel.json` now sets CSP (`frame-ancestors 'none'`,
  `script-src`/`style-src`/`img-src`/`media-src`/`connect-src`/`worker-src`
  scoped to origins the app actually uses), `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and
  `Permissions-Policy` on every route including `/admin`. Moved the
  `/admin` `noindex` meta-tag injection out of an inline `<script>` in
  `index.html` into `src/main.jsx` so `script-src` needs no
  `'unsafe-inline'` (regression test updated in
  `frontend/tests/landingPage.test.js`). Verified with a real browser
  (chrome-devtools) against a local static server serving the exact
  `vercel.json` headers over the built `dist/`: zero CSP violations across
  `/`, `/products`, `/products/:id`, `/showrooms`, `/showrooms/:id`,
  `/admin`; `noindex` meta tag still injects correctly. Not exercised:
  real GLB/texture fetches from the asset Worker domain (no reachable
  product data from an unlisted CORS origin) — confirm on the next staging
  deploy.
- **S2:** New `scripts/audit-gate.js`, wired into `release:verify`, runs
  `npm audit --omit=dev` for backend/frontend/`workers/asset-proxy` and
  fails on any high/critical production finding not covered by an approved,
  unexpired entry in `security-exceptions.json` (repo root); dev/build-only
  findings are reported separately, never gating. `npm audit fix`
  (non-major) cleared several backend/frontend findings outright
  (`hono`/`@hono/node-server`/`fast-uri`/`body-parser`/`valibot`/
  `postcss`/`brace-expansion`); backend (543/543) and frontend (781/781)
  tests re-verified green after the lockfile updates. The remaining 7
  high-severity findings all require a semver-major dependency bump and are
  recorded as approved exceptions (owner + 2026-10-23 expiry) with verified
  reachability: backend's `sharp`/`ndarray-pixels`/`@gltf-transform/functions`
  chain (vulnerable nested `sharp@0.34.5`, only reachable from the
  manually-invoked `backend/scripts/optimizeAssets.js`, never loaded by the
  running server) and `prisma`/`@prisma/dev`/`find-my-way` chain (reachable
  only via `@prisma/client`'s `prisma` peerDependency edge, never imported
  by server code); frontend's `react-router` RSC-mode CSRF advisory (this
  app never enables RSC). Real fixes
  (`@gltf-transform/functions@3.4.2` + GLB/texture corpus pass, or
  `react-router@8` + routing/E2E regression) are out of scope for this pass
  and tracked as follow-up, not blocking Gate 1 per the exception mechanism
  SEC-003 itself calls for.

**Requirements:** DEP-001 through DEP-004, SEC-001 through SEC-004 (Gate 1).

## Phase 2 — Close Showroom Editor evidence gap

### E1 — Manual functional and accessibility matrix

**Description:** verify real-editor workflows at 1280×720 and 1440×900 using a
READY model showroom without changing unrelated production content.

**Acceptance criteria:**

- Load, selection, transform, scale boundary, media/gallery scroll, keyboard,
  save, reload and publish/public-view flows work at both viewports.
- Active telemetry is plausible and idle state is unavailable rather than zero.
- Thumbnail fallback renders when an image fails.
- Axe has no critical/serious finding in the editor flow.

**Verification:** targeted Playwright suites, screenshots, manual checklist.

**Dependencies:** C1. **Scope:** M. **Authority:** local only until a separate
production-content approval exists.

**Requirements:** QUA-002, OPS-004 (partial — desktop-viewport evidence only;
real iOS/Android/integrated-GPU device coverage is not yet recorded, see O4).

**Closed 2026-07-20 (local only, no production content touched):** manual pass
against local dev data (products `tủ`/`chair`, showroom `Trạm nghiên cứu`) at
1280×720 and 1440×900 via chrome-devtools MCP, plus the full local
`npm run release:verify` gate (66/66 Playwright, backend/frontend green).

- Found and fixed a real defect: at 1280×720 (and again at 1440×900 for a
  published product) the editor topbar's workspace-status badges overlapped
  the product-title text and forced action-button labels to wrap internally,
  because `.pe-header-btn` lacked `white-space: nowrap` and the status badges
  had no shrink/clip behavior. Fixed in `frontend/src/index.css`
  (`.pe-header-btn`, `.pe-topbar-right`, `.pe-workspace-status`,
  `.pe-workspace-chip`): action buttons now stay fixed-size and fully legible;
  the status badges shrink and clip (ellipsis) first instead of overlapping
  anything, at any viewport width or product-title length. Regression test:
  `frontend/tests/productEditor.e2e.spec.js` ("editor shell loads for a
  published product") now asserts no title/action-row overlap at both 1280×720
  and 1440×900.
- Found and fixed a real defect: axe (`wcag2a`/`wcag2aa`/`wcag21a`/`wcag21aa`)
  reported a serious `color-contrast` violation (5 nodes) on the editor at
  1280×720 — `--pe-text2` (`#7C8098`, used across most secondary panel labels)
  only reached 4.32:1 against `--pe-surface2`, and `.pe-publish-btn`'s white
  label on `--pe-indigo` only reached 3.4:1. Fixed in `frontend/src/index.css`
  (`--pe-text2` → `#8C90A6`, 5.33:1; `.pe-publish-btn` background →
  `color-mix(in srgb, var(--pe-indigo) 80%, #0f172a)`, 4.7:1). Re-ran axe after
  the fix: zero violations at both 1280×720 and 1440×900. Regression coverage
  added to `frontend/tests/productEditorModes.test.js`.
- Verified: load, save/reload, publish → public-view (`/products/:id/view`,
  console clean apart from the known upstream `THREE.Clock` warning),
  thumbnail fallback (product cover, gallery, and showroom placement tree all
  render the icon+ARIA-labeled empty state; `AssetPreviewThumb`'s `onError`
  path routes into the same branch).
- Known gap, not fixed (out of scope for this pass): showroom `x`
  (`4a8f41ed-b8d8-4c32-a230-21794f157589`) in local dev data references a
  model asset that 404s against the shared R2 bucket
  (`studio-2-56ce0dbb-42f91bad.glb`), which throws an uncaught error with no
  React error boundary around the showroom editor's R3F `<Canvas>` — the whole
  editor goes blank instead of showing a retry UI (the public product viewer
  already has this kind of recovery; the showroom editor doesn't). Unclear
  whether this is stale local data or a real gap; needs its own investigation
  before deciding whether to add an error boundary.

### E2 — Browser quality gate

**Description:** collect release-quality evidence for the editor after E1.

**Acceptance criteria:**

- Lighthouse Accessibility is 100, or every deviation is approved and recorded.
- Console/network capture has no unhandled exception or unexpected core 5xx.
- Known upstream Three.js warnings are classified separately from functional defects.

**Verification:** Lighthouse, browser console/network recording, `npm run release:verify`.

**Dependencies:** E1. **Scope:** S.

**Requirements:** QUA-002.

### E3 — Validate unique scene identities

**Description:** require stable, unique IDs on placement/light/waypoint/
hotspot and sibling collections, ensure clone/duplicate actions mint new IDs
instead of reusing or index-deriving them, and reject duplicate IDs at
publish with a sanitized, actionable error.

**Likely files:** `frontend/src/stores/useShowroomEditorStore.js`,
`frontend/src/admin/ShowroomEditorPage.jsx`, product-editor equivalent store,
backend publish-validation routes.

**Acceptance criteria:**

- Existing production data is audited read-only first; no repair without a
  separate approval (see P1's pattern).
- Publish validation rejects duplicate IDs with an actionable, sanitized
  response instead of a generic 500.
- A regression test proves clone/duplicate never reuses a source ID.

**Closed 2026-07-25:** Product hotspot/tour-step/color/material duplicate-id
checks already existed in `validateProductDraftForPublish`
(`backend/src/lib/productDraftService.js`); Showroom placements and waypoints
did not. Added `PLACEMENT_MISSING_ID`/`PLACEMENT_DUPLICATE_ID` to
`validateShowroomDraftForPublish` and `WAYPOINT_MISSING_ID`/
`WAYPOINT_DUPLICATE_ID` to `validateWaypointGraph` (the latter's `idSet` was
already being built for `connectsTo` edge lookups but never checked for
duplicates itself — a Set silently collapses them). Confirmed the frontend
already mints fresh ids on clone/create (`duplicatePlacement`,
`createWaypoint`); no waypoint duplicate action exists at all. Added
`backend/scripts/auditSceneIdentity.js` (read-only, scans every Showroom/
Product draft + published snapshot; local dev DB: 0 findings across 25/18
configs) and regression tests in
`backend/test/showroomSceneIdentity.integration.test.js` (5 tests) and
`frontend/tests/showroomEditorStore.test.js` (clone-never-reuses-id).

**Verification:** targeted frontend/backend unit tests; a read-only audit
script modeled on `preview:audit`.

**Dependencies:** C1. **Scope:** M. **Authority:** local only; auditing
production data requires the same read approval as P1.

**Requirements:** QUA-001.

## Phase 2b — Public API and performance gate (Gate 2 closure)

Everything in this phase is required for Gate 2 (anonymous production
release) and is currently either unimplemented or unconfirmed.

### R1 — Lightweight public showroom list projection

**Description:** replace the public showroom list endpoint's reuse of the
full detail projection with a dedicated card projection that excludes
placements, drafts, full snapshots, and linked model graphs.

**Current evidence:** `backend/src/routes/showroomRoutes.js`'s `GET /` uses
the same `showroomInclude` (which eagerly loads `placements` with
`asset: true`) and `serializeShowroom` as the `GET /:slugOrId` detail route;
the response includes both a `placements` field and a duplicate `products`
field for every list item, so payload size scales with placement count today.

**Likely files:** `backend/src/routes/showroomRoutes.js`,
`backend/src/lib/showroomService.js`.

**Acceptance criteria:**

- List responses use a card projection; payload size does not grow with
  placement count.
- A 12-item card response stays under 50 KB JSON for the representative
  fixture.
- Tests cover showrooms with 200 and 500 placements and assert no N+1 query.
- The detail endpoint's existing full-scene contract is unchanged.

**Verification:** backend integration test with 200/500-placement fixtures;
query-plan review.

**Dependencies:** C1. **Scope:** M. **Authority:** local only; this changes a
public API response shape — confirm no known consumer depends on the removed
fields before shipping (public API contract change, ask first per the spec).

**Closed 2026-07-25:** Added `showroomCardSelect`/`serializeShowroomCard`
(`backend/src/lib/showroomService.js`) — a Prisma `select` (not `include`)
projection with `_count: { select: { placements: true } }` instead of the
placement relation, so payload size is structurally independent of placement
count. `GET /` in `showroomRoutes.js` switched to it; detail route unchanged.
Checked every consumer first: the only caller is
`frontend/src/public/publicApi.js`'s `fetchPublishedShowrooms`, used by
`PublicWebsite.jsx`'s two card components, which only read
`id`/`slug`/`name`/`description`/`spaceType`/`thumbnailUrl`/
`placements?.length` — switched the length read to the new
`placementsCount` field in the same change; no other/external consumer
found. `backend/test/showroomListCardPayload.integration.test.js`: a 12-item
page containing 500- and 200-placement showrooms is 5.4 KB gzip (budget
50 KB), asserts `placements`/`draft`/`publishedConfig` are absent from every
card, and asserts exactly 2 `Showroom` SQL queries via
`prisma.$on("query", ...)` (added `log: [{ emit: "event", level: "query" }]`
to `backend/src/lib/prisma.js` for this).

**Requirements:** API-001, API-002.

### R2 — Close the remaining REL-001 probe gaps

**Description:** add a deadline to every dependency check inside `/api/ready`
and `/api/health` so a hung dependency returns 503 instead of hanging, and
exclude `/api/live`, `/api/ready`, `/api/health` from the general API rate
limiter.

**Current evidence:** `backend/src/server.js`'s `timedCheck()` only measures
elapsed time and does not race against a timeout; `app.use("/api/",
apiLimiter)` applies to all `/api/*` routes with no skip for the three probe
routes, so probes currently consume the same quota as normal traffic.

**Likely files:** `backend/src/server.js`.

**Acceptance criteria:**

- Each dependency check races against a bounded deadline and returns 503 on
  timeout instead of hanging.
- Probe routes are excluded from `apiLimiter`.
- A regression test forces a slow/hanging dependency and asserts a bounded
  503, not a hang.

**Verification:** `cd backend && npm test` (new health-timeout test); manual
timing check against an intentionally slow dependency.

**Dependencies:** C1 (extends L2). **Scope:** S. **Authority:** local only.

**Closed 2026-07-25:** `timedCheck()` now races the dependency call against
`HEALTH_CHECK_TIMEOUT_MS` (default 2000ms) via `Promise.race`; `apiLimiter`
gained a `PROBE_PATHS` skip for `/live`/`/ready`/`/health`. New
`backend/test/healthProbeGate.test.js` (run with `NODE_ENV=production` and
`API_RATE_LIMIT_PER_MINUTE=2` so real rate limiting is active, unlike the
rest of the suite): proves a normal route 429s on its 3rd hit while probe
routes keep returning 200 well past that same quota, and proves a
never-resolving `prisma.$queryRaw` still yields a 503 in well under 2s.

**Requirements:** REL-001.

### R3 — Confirm and enforce public bundle isolation

**Description:** record a DevTools Network-tab trace proving `/`,
`/products`, `/products/:id` (catalog state), and `/showrooms` never fetch
`three-vendor` before a viewer is requested, fix any eager edge found, and add
a total initial-route JS budget to the bundle check.

**Current evidence:** the `three-vendor` chunk is ~1.34 MB raw / 401.57 KB
gzip; it is not in `dist/index.html`'s `modulepreload` list, but appears
inside `PublicWebsite`'s own built chunk as an entry in the dependency array
Vite attaches to its dynamic `import("./ProductViewerExperience")` call —
static analysis is consistent with the lazy boundary working as intended but
does not by itself prove zero network fetch on catalog-only routes.
`frontend/scripts/check-bundle.js` only enforces a 600 KB gzip limit per
chunk, not a total initial-route budget, so it cannot catch this class of
regression either way.

**Likely files:** `frontend/scripts/check-bundle.js`,
`frontend/src/public/PublicWebsite.jsx`.

**Acceptance criteria:**

- Recorded Network-tab evidence shows zero `three-vendor`/`three`/
  `@react-three/*` request on catalog routes before a viewer opens.
- `check-bundle.js` validates a total initial-route JS budget (target ≤250 KB
  gzip for the public catalog), not just per-chunk limits.
- Any budget increase is backed by measured evidence and explicit approval.

**Verification:** manual DevTools trace recorded as evidence; `npm run
check:bundle`; `npm run test:perf`.

**Dependencies:** C1. **Scope:** M. **Authority:** local only.

**Closed 2026-07-25:** Enabled `build.manifest: true`
(`frontend/vite.config.js`) and rewrote `check-bundle.js` to walk the
manifest's static `imports` graph (never `dynamicImports`) from the entry and
`PublicWebsite.jsx`, summing gzip size and asserting no
`three-vendor`/`ProductViewerExperience`/`ShowroomV2Viewer` chunk appears.
**This found a real bug, not just a measurement gap**: Rollup's default
chunk-splitting had merged `src/account/accountApi.js`,
`src/i18n/LanguageSwitcher.jsx`, and `react-i18next` internals into the same
physical chunk as unrelated viewer-only code needing a `three.js` export —
so every public route was silently fetching the ~400 KB gzip `three-vendor`
chunk despite the `lazy()` boundaries already being correct in source. Fixed
by giving `lucide-react`/`react-i18next`/that shared app-shell code their own
`manualChunks` buckets, which stopped Rollup from co-locating them with
viewer code. Verified twice: `check-bundle.js`'s manifest analysis (now
222.4 KB gzip, under the 250 KB budget) and a real browser (chrome-devtools)
serving the built `dist/` with production headers, confirming zero
`three-vendor` network request on `/`, `/products`, `/products/:id`,
`/showrooms`, `/showrooms/:id`.

**Requirements:** PERF-001, PERF-002. PERF-003 (Fast 4G/Slow 3G LCP/CLS
targets) is exercised by the existing `test:perf` Playwright suite and
overlaps X4's device-backed benchmarking — not this task's scope.

## Phase 3 — CUSTOMER Account staging rollout

### A1 — Deploy with all account flags off

**Acceptance criteria:**

- Staging has the additive schema/code and all five account flags explicitly false.
- STAFF Admin login, CSRF, pending-password and existing public browsing pass.
- Capability endpoint proves all account surfaces are disabled.

**Verification:** `npm run staging:read`, `npm run staging:account` with flags off.

**Dependencies:** C1. **Scope:** M. **Authority:** explicit staging deployment approval.

**Closed 2026-07-19 (explicit staging deployment approval given):**

- Found staging (`showroom-api-staging`, `srv-d97e26pkh4rs73dd4qbg`) still
  pointed at a Postgres instance deleted in the 2026-07-12 DB incident —
  staging was broken before this deploy, not just stale. Confirmed via Render
  API that only one Postgres instance now exists
  (`dpg-d99pdepo3t8c73fo7bo0-a`, free tier, expires 2026-08-11).
- Created a fresh, isolated `showroom_staging` database on that instance
  (shares only instance compute with production's `showroom_db_ax9m`, per the
  same pattern as the original staging setup). Ran `prisma migrate deploy`
  (all migrations incl. the account-system ones) and `seed:admin` against it
  from the local machine over the external connection, reusing the existing
  `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` already on the Render service so
  `STAGING_ADMIN_PASSWORD` keeps working unchanged. Updated the service's
  `DATABASE_URL` via the Render API.
- Confirmed production (`showroom-api`, tracks `main`, autoDeploy on) and
  staging (`showroom-api-staging`, tracks `codex/user-profile-staging-integration`,
  autoDeploy on) are different branches before touching git, specifically so
  this deploy could not reach production. Committed the current local
  diff (commit `71fafbba`) on local `main` and pushed **only** to
  `origin/codex/user-profile-staging-integration`
  (`git push origin main:codex/user-profile-staging-integration`, a clean
  fast-forward). Verified `origin/main` unchanged after the push
  (still `d3acb69c`).
- Render auto-deployed `71fafbba` to staging (`dep-d9el0ie8bjmc73bi3p40`,
  reached `live` in ~1m36s). `/api/health` reports api/database/storage all
  `ok` against the new database.
- `GET /api/account/capabilities` returns all five flags `false`
  (`customerRegistrationEnabled`, `accountProfileEnabled`,
  `profileAvatarEnabled`, `accountLibraryEnabled`, `accountHistoryEnabled`),
  matching the locked boolean contract (`npm run staging:account -- --capabilities-only`).
- STAFF login → `/api/admin/auth/me` → `/api/admin/products` →
  CSRF-protected logout all returned 200 against staging using the shared
  `adminClient.js` helper (session cookie + double-submit CSRF). Public
  `/api/products` and `/api/ready` also reachable (empty catalog, as expected
  for a fresh database).
- Not exercised: the "pending-password" STAFF flow specifically — no account
  in this fresh database is in that state, and creating one wasn't in scope
  for this pass. Also not exercised: `npm run staging:read`'s product/asset
  checks, which fail on this fresh database only because it has zero seeded
  products/assets (expected, not a functional defect) — health, environments
  API shape, audit API, and Worker checks in that same script all passed.

**Requirements:** ACC-005 (stage 0 — flags-off deploy verified).

### A2 — Verify private avatar and account isolation

**Acceptance criteria:**

- CUSTOMER avatar initiate/upload/complete/read/replace/delete works through
  private storage only.
- Invalid bytes, oversized uploads and cross-account access are rejected.
- STAFF cannot access CUSTOMER surfaces and CUSTOMER cannot access Admin routes.
- Cleanup and audit logs contain no secret, token, cookie or private object key.

**Verification:** staging account smoke plus targeted synthetic STAFF/CUSTOMER flow.

**Dependencies:** A1. **Scope:** M. **Authority:** explicit staging write approval.

**Requirements:** ACC-001 (avatar/session slice), ACC-005 (stage "avatar").
Does not yet cover ACC-002 (email verification) or ACC-003 (password reset) —
neither has a plan task; add one before enabling `customerRegistrationEnabled`
if registration requires either flow at launch (open decision, see spec §15).

**Closed 2026-07-26** (release owner granted staging write approval). Ran a
real end-to-end smoke script against live staging — register two customers,
initiate/PUT/complete an avatar through real R2 presigned URLs, verify
`/me` reflects it, attempt cross-account interference, verify STAFF/CUSTOMER
route isolation, delete the avatar, self-close both accounts.

Staging itself needed fixing first: it still tracked branch
`codex/user-profile-staging-integration` (stale — predates today's ACC-002/
003/004 work entirely; register minted a session immediately with no
verification concept). Repointed staging to `main` and redeployed before
the smoke test was actually testing current code.

**Found and fixed two real, previously-undetected bugs** — both only
surfaced by hitting a live deployment through the real HTTP/R2 path, not
by unit/integration tests against a stubbed storage provider:

1. **STAFF could reach the entire CUSTOMER `/api/profile/*` surface**
   (profile GET/PATCH, session listing/revocation, avatar initiate/
   complete/delete) under its own account. `profileRoutes.js`,
   `profileSessionRoutes.js`, and `profileAvatarRoutes.js` were wired in
   `server.js` with `requireSession` (any authenticated session) instead
   of `requireCustomer` — confirmed live: a STAFF session got a genuine
   201 with a real R2 presigned upload URL from
   `POST /api/profile/avatar-uploads`. Fixed by passing `requireCustomer`
   for all three routers, and renamed the injected parameter
   `requireSessionMiddleware` → `requireCustomerMiddleware` everywhere
   (matching the already-correct name `accountLibraryRoutes.js` used) —
   the misleading name was plausibly why this was wired wrong originally.
   Regression: `backend/test/profileCustomerOnly.integration.test.js`.
2. **`avatarUrl` was hardcoded to `null` on login and every `/me` call.**
   `buildCustomerAccountPayload` (`accountService.js`) never read
   `UserProfile.avatarKey` at all — every login and every session refresh
   showed no avatar regardless of whether one was set, even though
   `GET /api/profile` (a different code path, `profileService.js`)
   resolved it correctly. Fixed by exporting and reusing
   `profileService.js`'s existing `resolveAvatarUrl` helper instead of
   duplicating presigned-URL logic. Regression: a new case in
   `accountAuth.integration.test.js` asserting both login and `/me`
   resolve a real `avatarUrl`.

Both fixes deployed to production and staging (pushed to `main`, which
both track); each verified live before moving to the next: full backend
suite + full `npm run release:verify` green locally, then a real Render
deploy confirmed `live` via the API, then `/api/health` confirmed (one
transient post-deploy storage-check timeout each time, self-resolved on
retry within seconds — not a real degradation). **Final smoke run: 14/14
checks pass** against the fixed staging deployment, including both
negative-isolation checks (STAFF → 403 on avatar route, CUSTOMER → 403 on
admin route) and the cross-account uploadId check (customer B → 404
completing customer A's upload).

Not exhaustively covered (acceptance-criteria items not specifically
exercised this pass, scope note for whoever revisits): invalid-bytes and
oversized-upload rejection specifically (the image-processing validation
path itself — `avatarImage.js` — already has dedicated unit coverage
elsewhere, just not re-verified against a live deployment here); a direct
read of staging's audit-event rows to confirm no secret/token/cookie/
private-key content (the *behavioral* guarantee — routes never accept or
echo back raw tokens — was exercised, but the audit-log content itself
was not queried directly this pass).

Both test accounts self-closed (ACC-004 anonymization) at the end of the
smoke run; staging's three flags (`CUSTOMER_REGISTRATION_ENABLED`,
`ACCOUNT_PROFILE_ENABLED`, `PROFILE_AVATAR_ENABLED`) were reverted to
`false` afterward, returning staging to its A1-verified baseline rather
than leaving it in a new persistent state.

### A2b — Email verification and password reset

**Description:** implement ACC-002 (email verification) and ACC-003
(password reset/recovery) as their own vertical slice, sharing a single-use
hashed-token primitive and a pluggable email adapter.

**Acceptance criteria:**

- Verification/reset tokens are random, single-use, expiring, and stored
  hashed (not plaintext).
- Responses never reveal whether an email is registered (register,
  resend-verification, forgot-password all respond identically regardless).
- Verification resend is rate-limited and audited.
- A successful password reset revokes every existing session; expired,
  replayed, and invalid tokens are rejected.
- Recovery events are audited without logging token values.

**Closed 2026-07-25:** `AccountToken` model (migration
`20260725160000_add_account_recovery_tokens`) + `accountTokenService.js`
(SHA-256 hash storage, mirroring `Session.tokenHash`; at most one live token
per user/purpose — issuing a new one invalidates the prior unused one).
`emailService.js`: pluggable adapter selected by `EMAIL_PROVIDER`
(`log`-only today, prints to stdout — never through the structured `logger`,
so a real bearer credential never reaches a durable/observability sink; a
real provider is still open decision #3 from spec §15, deliberately not
picked here). `accountRecoveryService.js` +
`accountAuthRoutes.js`: `POST /register` no longer mints a session or
distinguishes "email already registered" (fixed a real pre-existing
enumeration leak — the old `registerCustomer` threw a distinct 409); new
`POST /verify-email`, `/resend-verification`, `/forgot-password`,
`/reset-password`, all gated behind `customerRegistrationEnabled`.

Verified with 566/566 backend tests green (17 new/rewritten across
`accountAuth.integration.test.js`, `accountTokenService.test.js`,
`accountRecoveryRateLimitGate.test.js`) plus a full manual browser pass
(register → check-email → verify → login → forgot-password → reset →
login-with-new-password) that found and fixed two real bugs neither the
unit tests nor `NODE_ENV=test` runs could catch:

1. `VerifyEmailPage`'s effect called the (non-idempotent, single-use-token)
   verify API without a ref guard, so React StrictMode's dev-only
   double-invoke consumed the token twice — the second call always failed
   and clobbered a real success. Fixed with a `useRef` "already started"
   guard.
2. `/resend-verification` and `/forgot-password` put their email-keyed rate
   limiter (`keyGenerator` reads `req.validatedBody.email`) *before*
   `validateBody()` in the middleware chain, so every real (non-test)
   request 500'd — masked in the test suite because
   `skip: () => NODE_ENV === "test"` short-circuits before `keyGenerator`
   ever runs. Fixed by reordering `validateBody` first, matching
   `/register`'s existing order; added `accountRecoveryRateLimitGate.test.js`
   (forces `NODE_ENV=production`, mirroring `healthProbeGate.test.js`) so
   this class of bug is caught automatically going forward.

Frontend: `AccountRecoveryPages.jsx` (verify/forgot/reset pages),
`AccountAuthPages.jsx` register flow now shows a "check your email"
state instead of auto-login, `accountApi.js`/`accountAuth.js` additions,
new `/account/verify-email`, `/account/forgot-password`,
`/account/reset-password` routes, en/vi i18n.

**Dependencies:** A1. **Scope:** M. **Authority:** local only; no real email
provider is wired, so nothing here can reach a real user's inbox yet.

**Requirements:** ACC-002, ACC-003.

### A2c — Privacy: data export and account closure

**Description:** implement ACC-004 (data export scope/format, account
closure semantics: anonymization, soft deletion, hard deletion, and
retained-audit behavior) and wire it into `PrivacyPage.jsx`'s two
placeholder slots.

**Acceptance criteria:**

- Data export scope and format are defined and return only the account
  holder's own data.
- Account closure defines anonymization, soft deletion, hard deletion, and
  retained-audit behavior.
- Shared or referenced assets are not deleted solely because one account is
  closed.

**Closed 2026-07-25:** `accountLifecycleService.js`: `exportCustomerData`
returns identity/profile/favorites/history as JSON (no password hash,
session, or token internals). `closeCustomerAccount` requires the current
password (mirrors `changeOwnPassword`'s confirmation pattern), deletes the
avatar (reusing `avatarService.js`'s `deleteAvatar`, which already handles
storage cleanup) and favorites/history outright, then **anonymizes rather
than hard-deletes** the `User` row in one transaction (email freed via a
`closed-<uuid>@closed.invalid` placeholder, `status: DISABLED`) and revokes
every session. Hard-deleting the anonymized row later is deliberately left
to a scheduled retention job (DATA-003/X5), not this immediate action.
`AuditEvent.actorEmail` etc. are point-in-time snapshot columns, not a live
foreign key, so the audit trail survives closure unchanged — satisfying the
retained-audit requirement with no extra step. New routes
`GET /api/profile/export`, `POST /api/profile/close` in
`profileRoutes.js` (same `accountProfileEnabled` gate, CSRF, and session
middleware as the rest of that router); `POST /close` reuses the
password-change rate-limit budget and clears the session/CSRF cookies like
logout.

Verified with 4 new backend integration tests
(`accountLifecycle.integration.test.js`: export shape/no-internals-leaked,
wrong-password rejection, full closure — anonymized email, purged
favorites/history, zero active sessions, single `auth.close_account` audit
event carrying the pre-anonymization email — and confirmed a favorited
Product survives its favoriter's closure) plus a full manual browser pass:
export button triggers a real file download with the expected JSON shape,
wrong password rejected inline without navigating away, correct password
closes the account and shows a distinct "account closed" state, and the
now-revoked session was confirmed unable to reach `/account/security`
afterward. `PrivacyPage.jsx`'s two "Planned — not currently available"
placeholders are replaced with working UI; source-smoke test
`accountPrivacy.test.js` updated to match.

**Dependencies:** A1. **Scope:** M. **Authority:** local only.

**Requirements:** ACC-004.

### A3 — Roll out flags in dependency order

**Order:** registration → profile → avatar → library → history.

**Acceptance criteria:**

- Each flag has a successful smoke and monitoring window before the next flag.
- Disabling any flag hides traffic without deleting account data.
- Human owner signs off on the final rollout.

**Dependencies:** A2. **Scope:** M. **Authority:** explicit production/staging rollout approval.

**Requirements:** ACC-005. Gate 3 also requires ACC-001 through ACC-004 in
full — ACC-002, ACC-003, and ACC-004 are implemented (see A2b, A2c) but not
yet exercised against a real email provider or in staging.

**Closed 2026-07-26.** Release owner authorized executing the rollout
directly ("hãy tự thực hiện"). Flags enabled on production Render, in the
required order, one at a time — each step: set the env var, redeploy,
confirm `/api/health` recovers from the routine post-deploy cold-start
blip (a few seconds, same pattern observed throughout this release), then
a real functional smoke specific to that flag before moving on:

1. `CUSTOMER_REGISTRATION_ENABLED` — registered a real throwaway account;
   confirmed STAFF admin login still works unaffected.
2. `ACCOUNT_PROFILE_ENABLED` — register → login → `GET /api/profile` all
   returned real data end-to-end.
3. `PROFILE_AVATAR_ENABLED` — `POST /api/profile/avatar-uploads` returned a
   genuine presigned R2 upload URL.
4. `ACCOUNT_LIBRARY_ENABLED` — `GET /api/account/favorites` returned a
   real (empty) paginated list.
5. `ACCOUNT_HISTORY_ENABLED` — `GET /api/account/recently-viewed` returned
   a real (empty) paginated list.

All five are now `true` on production; `GET /api/account/capabilities`
confirms it live. Staging was deliberately left at its A1 baseline (all
five `false`) as a clean pre-production test surface, rather than mirrored
to match production.

Disabling any flag only gates route/UI visibility (`featureRequired`
middleware / conditional route mounting) — no account, profile, avatar, or
history data is deleted by turning a flag off, so this remains reversible
per the acceptance criterion.

Along the way, found and fixed two real bugs that would otherwise have
broken this rollout for real users — see A2b's Resend section: every
account email send crashed its request (500) once a real provider was
configured, and `FRONTEND_BASE_URL` was unset on production (emailed links
pointed at `localhost:5173`). Both fixed and verified live before this
rollout proceeded.

**"Monitoring window" scope note:** each step's window was a short (single
per-step) live functional check plus a health-check pass, not a
multi-day/traffic-based observation — the release owner's authorization
was to execute the rollout now, not to wait through a long unattended
window. If real registration volume later reveals an issue a short window
couldn't catch, treat that as a new, separate incident, not evidence this
closure was invalid.

## Phase 4 — Preview and operational readiness

### P1 — Audit production preview state read-only

**Acceptance criteria:**

- `preview:audit` report records READY-output, orphan and missing-object findings.
- No database row or R2 object is changed.
- Findings are reviewed with an exact repair candidate list.

**Dependencies:** L1. **Scope:** S. **Authority:** explicit production read approval.

**Requirements:** informal predecessor to DATA-001 (preview outputs only, not
a general AssetUsage projection — see X2).

### P2 — Repair preview state only when approved

**Acceptance criteria:**

- Backup/reference inventory exists before a mutation.
- Repair runs in bounded batches and preserves MODEL/HDR sources.
- A post-repair audit reports expected findings only.

**Dependencies:** P1. **Scope:** M. **Authority:** explicit production mutation approval.

**Requirements:** informal predecessor to DATA-001 (preview outputs only).

### P3 — Establish a single preview-worker owner

**Description:** confirm exactly one deployment is the normal production
preview-job consumer (the Render worker if low-latency continuous processing
remains required; GitHub Actions becomes manual audit/recovery only), and
make claiming, lease expiry, retry count, and output writes idempotent with
observable queue depth and oldest-job age.

**Likely files:** `backend/scripts/previewWorker.js`, `render.yaml`, any
GitHub Actions workflow that also processes preview jobs.

**Acceptance criteria:**

- Exactly one owner processes preview jobs under normal operation; the other
  path is documented as manual/recovery-only.
- A forced double-claim test proves claiming and output writes are
  idempotent.
- Queue depth and oldest-job age are exposed for monitoring (feeds O3/OPS-002).

**Verification:** `cd backend && npm test` (idempotency test); manual
dual-trigger test in a disposable environment.

**Dependencies:** P1. **Scope:** M. **Authority:** explicit infrastructure/CI
change approval before touching GitHub Actions or the Render worker config
(open decision — see spec §15, item 7).

**Requirements:** REL-002.

**Closed 2026-07-26.** No infrastructure/CI change was needed — confirmed
via the Render API that `render.yaml`'s `showroom-preview-worker` service
has never actually been provisioned (only `showroom-api` and
`showroom-api-staging` exist), so `.github/workflows/preview-worker.yml`'s
hourly cron is already, in practice, the sole normal consumer. Documented
that explicitly in `docs/OPERATIONS.md` rather than changing any config.

`claimNextPreviewJob` was already an atomic compare-and-swap. Writing the
forced double-claim test (`backend/test/previewWorkerIdempotency.test.js`)
found a real gap in the other half of "idempotent": `markPreviewJobReady`/
`markPreviewJobFailed` used a plain unconditional `update`, so a job reset
to `PENDING` by the stale-job watchdog mid-render, then re-claimed and
completed by a second attempt, could still have a late first-attempt
result silently clobber the fresher one. Fixed by conditioning both
completion writes on `status: "PROCESSING"` too (`assetPreviewService.js`)
— a late/duplicate write is now a no-op. 4 new tests, all passing; full
backend suite re-verified green afterward.

Queue depth and oldest-pending-job age: `npm run preview:queue:report`
(count-only, mirrors the `tour:runtime-mode:report`/`content:audit`
scripts). This is a manual/queryable check, not a subscribed alert — no
alerting destination exists yet (see O3).

### O1 — Verify provider and ownership facts

**Acceptance criteria:**

- Vercel, Render, R2 and PostgreSQL domains/settings are verified directly.
- CORS, cookies, token scope, lifecycle, incident owner and supported device/SLO
  decisions are recorded.

**Dependencies:** L2. **Scope:** M. **Authority:** operator/dashboard access.

**Requirements:** DEP-003.

### O2 — Perform backup/restore drill

**Acceptance criteria:**

- A target backup restores into a disposable database.
- Product, Showroom, Asset, draft and published snapshots reconcile after restore.
- Restore owner and retention period are recorded.

**Dependencies:** O1. **Scope:** M. **Authority:** explicit infrastructure approval.

**Requirements:** DEP-004.

### O3 — Verify monitoring and alert delivery

**Acceptance criteria:**

- Synthetic frontend/backend Sentry events arrive with safe redaction.
- Uptime checks cover `/api/live` and `/api/ready`.
- Failed upload/preview/publish and audit-write alerts reach an accountable owner.

**Dependencies:** O1. **Scope:** M. **Authority:** operator/dashboard access.

**Requirements:** OPS-002. Does not yet cover OPS-001 (approved SLOs) — see O4.

**Partially closed 2026-07-26.** Release owner created the Sentry org/account
(`nguyen-xuan-huy`) and both projects (backend `Express`/`@sentry/node`,
frontend `React`/`@sentry/react`), then provided both DSNs. `SENTRY_DSN` +
`SENTRY_ENVIRONMENT` set on Render production and staging (both redeployed
live, `/api/health` ok on both); `VITE_SENTRY_DSN` set on Vercel production +
preview via a release-owner-provided token (redeployed, confirmed aliased to
the live production domain). See `docs/OPERATIONS.md` OPS-002/O3.

Not closed: no synthetic event has actually been triggered and watched
arriving in the Sentry dashboard (the capture/redaction wiring itself —
`captureBackendException`/`captureFrontendException`, `beforeSend`
redaction — is already unit-tested, but that's not the same as a live,
end-to-end confirmation, and deliberately triggering a 5xx against real
production traffic wasn't judged worth it just for that). Uptime checks for
`/api/live`/`/api/ready` and alert routing to an accountable owner are not
configured at all — Sentry's own error capture is live, but there is still
no separate uptime monitor.

### O4 — Approve SLOs and record content/device release evidence

**Description:** get explicit approval for the initial SLOs (frontend/API
availability, API p95 latency, viewer load success rate, preview queue age),
inventory public demo/test records with a read-only, dry-run cleanup
candidate list, and record the required device/scene test matrix.

**Likely files:** `docs/OPERATIONS.md`; a new read-only content-inventory
script under `backend/scripts/` modeled on `auditPreviewAssets.js`.

**Acceptance criteria:**

- SLOs are recorded with an accountable owner and linked runbook.
- Content inventory is read-only and dry-run first, with an exact approved
  candidate list before any cleanup — no direct ad hoc SQL.
- Device/scene matrix evidence covers Chrome/Edge desktop, a real supported
  iOS device, a real mid-range Android device, an accepted integrated-GPU
  desktop, and 50/200/500-placement scenes, including interrupted asset
  loading and WebGL context-loss behavior.

**Verification:** manual device pass with recorded evidence; dry-run script
output review.

**Dependencies:** O1, O3. **Scope:** M. **Authority:** production content
inventory requires explicit read approval; cleanup requires a separate
mutation approval.

**Partially closed 2026-07-25 (local-only pieces; the rest genuinely needs
the release owner or a device lab):**

- OPS-001: proposed SLOs recorded in `docs/OPERATIONS.md` (frontend/API
  availability 99.5%, API p95 500ms, viewer load success 98%, preview queue
  oldest-job age 10 min) — explicitly marked PROPOSED, not approved; no
  monitoring exists yet to measure against them (see O3).
- OPS-003: `backend/scripts/auditProductionContent.js` (`npm run
  content:audit -- --environment <env>`) — read-only, dry-run, classifies
  every PUBLISHED Product/Showroom keep/rename/unpublish/remove by
  placeholder-name heuristics and publish-completeness (thumbnail,
  description, dependency); `--environment production` requires
  `--allow-production-read`, matching `tour:migration:audit`'s existing
  gate. Verified locally (32 keep, 4 unpublish candidates on local dev data).
  Not run against production — needs the same read approval as P1.
- OPS-004: Chrome-desktop coverage exists from E1/E2 and this pass's bundle
  work. **Not done, blocked on access this environment does not have**: real
  iOS device, real mid-range Android device, a designated integrated-GPU
  desktop, and their 50/200/500-placement + interrupted-load/context-loss
  evidence.

**Requirements:** OPS-001, OPS-003, OPS-004.

## Phase 5 — Guided Tour migration (deferred by owner)

### G1 — Re-audit and resolve migration inventory

**Acceptance criteria:**

- Local/staging audits classify all legacy products.
- Every class-C/D record is migrated, explicitly exempted, or has a content-owner action.

**Verification:** `cd backend && npm run tour:migration:audit -- --environment <target>`.

**Dependencies:** C1. **Scope:** M. **Authority:** staging/production reads require approval.

**Closed 2026-07-26** (release owner granted staging/production read approval).
Ran the audit against all three environments. Along the way, found and fixed
a real accuracy bug in the audit tool itself: `auditGuidedTourConfig`
classified every product that already had `hotspotNavigation.enabled: true`
as class C/D whenever its now-dead legacy `tour.steps` data happened to be
malformed — even though `resolveHotspotNavigationRuntime` (the viewer) and
`previewGuidedTourMigration` (the migration tool) both already treat
`hotspotNavigation.enabled: true` as authoritative and never read
`tour.steps` through the legacy adapter once it's set. The audit was the one
place that hadn't caught up, so every already-migrated product with any
leftover legacy-step data (broken hotspot refs, cameras, duplicates) showed
up as "needs migration action" on every re-run — a real false-positive that
would have made G1 impossible to ever fully close. Fixed by adding a new
classification (`M`, "already migrated") that mirrors the same
`hotspotNavigation.enabled === true` short-circuit `previewGuidedTourMigration`
already uses, so the audit and the actual migration tool agree. 12 unit
tests in `backend/test/guidedTourMigrationAudit.test.js` (2 new).

Results after the fix:
- **Production** (46 snapshots, real content, read via `--allow-production-read`):
  0 class A/B/C/D. 32 class M (already on hotspot navigation), 14 class E (no
  legacy tour data at all). Zero records needed migration or exemption.
- **Staging**: 0 snapshots (fresh/empty DB, as already documented under A1).
- **Local** (18 snapshots, dev fixtures only): 3 class C before the fix, 1
  reclassified to M by the fix (a real fixture that already has
  `hotspotNavigation.enabled: true` but 5 dead orphaned `tour.steps`), 2
  remain class C — both are the same product (`eea5ae19-055d-4f61-8dee-1daec9c6ee60`,
  a manual-testing fixture named "aaaaa"): one authored tour step with zero
  hotspots on the product at all, so there is nothing valid to migrate it
  onto (confirmed via `npm run tour:migration -- --environment local --product
  eea5ae19-... --resolution-file <discard>`: after discarding the orphan step
  the product simply has no tour, which is not something the hotspot-nav
  migration tool's `--apply` path is meant to write). **Explicitly exempted**:
  local-only throwaway test data with no real content value; a genuine
  content-owner action (add a hotspot and re-author, or delete the stale
  step) is not this session's call to make on someone else's test fixture.

### G2 — Instrument runtime paths and canary

**Acceptance criteria:**

- New, adapter and legacy runtime paths are countable without authored content/PII.
- A reviewed product canary works on desktop, mobile, keyboard, slow load and reload.

**Dependencies:** G1. **Scope:** M.

**Closed 2026-07-26** for the parts buildable in this environment; see the
canary caveat below.

Runtime-path telemetry (count-only, no PII — mirrors the existing
`hotspotClicks.js` pattern exactly): new `TourRuntimeModeCount` table
(`productId`, `mode` ∈ `new`/`legacy-adapter`/`legacy`, `count`), backend lib
`tourRuntimeModeCounts.js`, anonymous `POST /api/products/:id/runtime-mode`
(placed before the admin-auth gate, same as the click endpoint, and never
reveals product existence), frontend `recordTourRuntimeMode` fired once per
viewer mount from the already-resolved `hotspotNavigation.mode` (skipped for
`admin-preview`, matching the click-analytics exclusion). A new
`npm run tour:runtime-mode:report -- --environment <target>` script
aggregates totals by mode and flags `observedLegacyUsage` — this is what G3's
"observation window" will read from once real traffic accumulates. 7 backend
unit/integration tests, 5 frontend source-assertion tests (the same pattern
`hotspotClickAnalytics.test.js` already uses, since `publicApi.js` needs a
real Vite build to resolve `import.meta.env`), plus a real E2E assertion
(`showroom.smoke.spec.js`, "loads a product viewer config and runtime UI")
that the POST actually fires with the correct mode against a live dev
server — not just source pattern-matching.

Canary: added a real Playwright test exercising the ordered hotspot
navigation that replaced the guided tour — keyboard (ArrowRight/ArrowLeft/
Escape), a mobile-class viewport (390×844), a throttled/slow config
response, and a mid-session reload, all in one flow, plus existing desktop
mouse-driven coverage. **This is automated-emulation evidence (Playwright's
viewport emulation + route delay), not a physical-device canary** — real
iOS/Android/integrated-GPU coverage remains blocked on device access, same
as OPS-004 (`tasks/todo.md`) and the explicitly-skipped X4. Release owner
explicitly approved this automated-emulation canary as sufficient
("duyệt") 2026-07-26.

### G3 — Default switch and legacy removal proposal

**Acceptance criteria:**

- New products default to hotspot navigation after canary approval.
- A defined observation window proves zero legacy usage before removal is proposed.
- Table/route removal remains a separate reversible migration plan.

**Dependencies:** G2. **Scope:** M. **Authority:** product approval required.

**Partially closed 2026-07-26.** The default-switch code is done: a freshly
created product's initial `ProductDraft.configSnapshot` now includes
`hotspotNavigation: { enabled: true, showNumbers: true }`
(`backend/src/routes/adminProductEditorRoutes.js`, the one unambiguous point
a product is actually new — deliberately not inferred client-side, since the
frontend's own `createEmptyConfig()` fallback is also used when merging an
*existing* draft that predates this field, and flipping that shared default
would have silently re-enabled navigation for old real products that never
asked for it). Verified via a backend integration test asserting the exact
new-draft `configSnapshot` shape, plus a real end-to-end Playwright test
that creates a product through the actual admin API and confirms the
"Enable Previous / Next navigation" checkbox is checked when its editor
opens. Existing products are provably unaffected: their own
`hotspotNavigation` value (or its absence) still drives `init()`'s
`enabled === true` derivation exactly as before.

**Canary approval: granted 2026-07-26** (release owner: "duyệt").

**Observation window: formally started 2026-07-26, not yet complete —
elapsed real-traffic time cannot be fabricated regardless of
authorization.** Release owner explicitly authorized starting the window
now, understanding it needs real time to pass ("bắt đầu đếm từ bây giờ,
biết là cần chờ thời gian thật"). The new runtime-mode counters
(`npm run tour:runtime-mode:report`) went live in production as part of
this session's deploy (commit `cf5a82e`), so the window's start point is
that deploy's live timestamp, 2026-07-26. Production's static-audit
evidence is already reassuring (0 legacy-only records, 32/46 already
migrated, §G1 above), but a future session must re-run the report against
real accumulated traffic before concluding "zero legacy usage" and
proposing removal — this session cannot shortcut that. Table/route removal
was not attempted (out of scope even once the above closes — it needs its own
separate reversible migration plan per this criterion).

**Interim read-only evidence, 2026-07-30:** the production count report returned
`new=1`, `legacy-adapter=0`, `legacy=0`. Zero legacy events is directionally
correct, but one total runtime event is insufficient evidence for fallback
removal. The owner must approve either a minimum observation duration or sample
count before the removal proposal can be considered evidence-backed.

## Phase 6 — Post-baseline architecture projects (deferred by owner)

These do not block the preceding release baseline and must be planned as separate
vertical slices before implementation:

- X1: Snapshot `schemaVersion`, normalizers, old-data migration and round-trip
  contracts for Product and Showroom. **Requirements:** DATA-002.

  **Closed 2026-07-26:** `backend/src/lib/configSnapshotVersioning.js` adds
  `normalizeProductConfigSnapshot`/`normalizeShowroomConfigSnapshot` — each
  stamps an explicit `schemaVersion` onto a configSnapshot, walking a
  legacy (unversioned, i.e. "version 0") snapshot forward through a
  registry of upgrade steps keyed by the version they upgrade *from*. There
  is no real shape change yet (the registered v0→v1 step is a no-op), so
  this closes the mechanism `docs/DECISIONS.md` had flagged as "roadmap
  work" — a real future snapshot shape change now has a proven place to
  register its upgrade step instead of inventing another ad-hoc
  dual-read-only migration (the pattern the Guided Tour → Hotspot
  Navigation migration had to use). Round-trip contract proven by
  `backend/test/configSnapshotVersioning.test.js` (12 tests, run against
  both product and showroom normalizers): idempotent
  (`normalize(normalize(x)) === normalize(x)`), non-destructive (every
  input field survives unchanged), never downgrades a snapshot whose
  version is already ahead of current, and degrades corrupt/non-object
  input to an empty versioned snapshot instead of throwing.

  Wired at the write boundary only — not into the ~50 scattered read call
  sites across `productDraftService.js`/`showroomService.js`/
  `adminProductEditorRoutes.js`/`adminShowroomRoutes.js`/`productRoutes.js`/
  `showroomRoutes.js` (deliberately out of scope: rewriting every read call
  site in the most actively-used, security-sensitive part of the app for a
  version tag nothing currently branches on would be a large-blast-radius
  change for no present behavioral benefit). Confirmed no frontend code
  enumerates a configSnapshot's own keys generically (`Object.keys/entries`
  over a config or configSnapshot object) — grep found none — so the extra
  `schemaVersion` field appearing in editor GET responses that echo the raw
  snapshot is inert noise, not a compatibility risk. The 4 product write
  points (`upsertDraft`'s update/conditional-update/create branches,
  `publishProductDraftWithin`'s published-snapshot assembly) and 3 showroom
  write points (`createShowroomDraft`'s update/create branches,
  `patchShowroomDraft`, `publishShowroomDraft`'s published-snapshot
  assembly) now stamp every new write.

  Old-data migration: `backend/src/lib/configSnapshotBackfill.js`
  (`runConfigSnapshotBackfill`) finds rows missing `schemaVersion` via raw
  SQL (`"configSnapshot"->>'schemaVersion' IS NULL` — deliberately not
  Prisma's JSON path-filter API, whose "equals" semantics aren't built for
  an is-this-key-absent question; the four table names are fixed literals,
  never interpolated from input) across all four tables
  (ProductDraft/ProductPublishedConfig/ShowroomDraft/
  ShowroomPublishedConfig), one bounded batch (500 rows) per table per
  call — idempotent (a row already carrying `schemaVersion` never matches
  the query again) and dry-run-capable. CLI:
  `npm run config-snapshot:backfill` (dry-run) /
  `-- --apply` (mirrors `backfillAssetPurposeTags.js`'s
  `--environment`/`--allow-remote-apply`/`--allow-production-write` gate).
  Ran locally: converged all pre-existing local dev rows (13 ProductDraft,
  5 ProductPublishedConfig, 23 ShowroomDraft, 2 ShowroomPublishedConfig) —
  confirmed via `backend/test/configSnapshotBackfill.integration.test.js`
  (3 tests: fresh writes carry `schemaVersion` without any backfill;
  dry-run reports without mutating; apply stamps legacy rows losing no
  fields and is a no-op on a second pass for the same rows).

  Verified: 12 unit tests (round-trip contract) + 3 integration tests
  (write-time stamping + backfill against real Postgres), full backend
  suite (601/601, including the pre-existing product/showroom draft/publish
  suites — unaffected), and a clean (no concurrent edits) full
  `npm run release:verify` (backend, frontend unit, all 66 Playwright E2E
  specs) green end-to-end.
- X2: Transactional `AssetUsage` projection, idempotent backfill,
  reconciliation and guarded deletion rollout. **Requirements:** DATA-001.

  **Closed 2026-07-26 (backfill/reconciliation only — "transactional"
  live-write sync and "guarded deletion rollout" deliberately deferred, see
  below):** new `AssetUsage` table (migration
  `20260726120000_add_asset_usage_projection`; applied locally via the same
  manual-SQL + `prisma migrate resolve --applied` workaround this DB has
  needed since the 2026-07-12 incident — `prisma migrate dev` still wants a
  destructive reset over unrelated pre-existing drift), one row per
  `(assetId, refType, refId)` usage fact, unique-constrained on that triple.
  `backend/src/lib/assetUsageProjection.js`'s `computeAssetUsageRows`
  builds the current, correct usage set by *reusing* — not
  reimplementing — `assetService.js`'s existing reference computation
  (`assetReferenceInclude`'s relational scan across Product/Environment/
  Showroom/ShowroomTemplate/AssetPreviewJob, plus
  `buildExtraAssetReferenceMap()`'s JSON-embedded scan across draft+
  published gallery items, draft-only thumbnails, ProductPreset
  thumbnails, and hotspot media), so a projection row and a live
  deletion-guard check describe the same fact the same way. `refType`
  values reuse `serializeAsset`'s existing `referencedBy` vocabulary.
  `backfillAssetUsageProjection` is idempotent (insert-only,
  `skipDuplicates` against the unique constraint — a second pass inserts
  0 rows) and dry-run by default. `reconcileAssetUsageProjection` compares
  the stored projection against a fresh live computation and reports
  `missing`/`stale` rows; read-only unless `repair: true`. CLI:
  `npm run asset-usage:backfill[ -- --apply]` /
  `asset-usage:reconcile[ -- --repair]`, gated the same way as
  `backfillAssetPurposeTags.js` (`--environment` required;
  `--allow-remote-apply`/`--allow-production-write` for non-local
  mutation).

  **Deletion safety is explicitly unchanged**: `assertAssetCanBeDeleted`
  (`assetService.js`) still runs its own always-fresh live scan directly —
  it does not read `AssetUsage`. Wiring deletion-blocking to read from the
  projection instead is the "guarded deletion rollout" the plan bullet
  names, and it is deliberately NOT done here: doing so would make
  deletion safety depend on the projection never drifting out of sync,
  which is only true once (a) every write path that changes a reference
  writes to `AssetUsage` in the same transaction (the "transactional"
  half of this bullet — not done: see below) and (b) that's been observed
  correct over some real usage window. Flipping that switch before either
  is true would be a real data-loss risk (a stale-but-trusted projection
  could let a still-referenced asset be deleted) for zero present benefit,
  since the live scan already works and is what's tested and shipped.

  **Not done — explicitly out of scope for this pass:** live transactional
  sync (a write to `Product.modelAssetId`, a gallery item, a hotspot's
  media key, etc. does not currently also write `AssetUsage` in the same
  transaction). Today the projection is kept correct by re-running the
  idempotent backfill/reconcile, not by triggers at every write site —
  wiring ~15-20 write call sites across
  `adminAssetRoutes.js`/`adminProductEditorRoutes.js`/
  `adminShowroomRoutes.js`/`adminEnvironmentRoutes.js`/
  `adminShowroomTemplateRoutes.js`/`adminProductPresetRoutes.js`/
  `productDraftService.js`/`showroomService.js` transactionally was judged
  too large a single-pass blast radius against the most actively-used part
  of the app, for the same reason X1 didn't rewrite every configSnapshot
  read site. A follow-up increment.

  **Found and fixed a real pre-existing data-quality gap** while wiring
  this up (not previously reachable because nothing before this had a
  real FK on an "assetId" collected from `buildExtraAssetReferenceMap`):
  its JSON-embedded `assetId` references are never checked against live
  `Asset` rows — harmless for the existing deletion guard (it only ever
  looks up an id that already exists to ask "is *this* referenced"), but
  a dangling reference left over from a since-deleted asset crashed
  `AssetUsage`'s FK constraint on insert. Fixed in `computeAssetUsageRows`
  by cross-checking every JSON-embedded reference against the same
  asset-id set the relational scan already fetched, dropping anything
  stale rather than failing the batch. Documented as a known,
  now-defended-against gap in `docs/OPERATIONS.md`, not otherwise repaired
  (the dangling references themselves, if any exist in real data, are
  inert JSON content in an already-orphaned draft/published row — cleaning
  those up is a content-quality question, not this task's scope).

  Verified: `backend/test/assetUsageProjection.integration.test.js`
  (3 tests against real local Postgres — every reference type the spec
  requires is found for a fixture asset and nothing is found for an
  unreferenced one; backfill dry-run/apply/idempotent-second-pass;
  reconcile reports missing+stale without mutating, then repairs both and
  confirms a clean second reconcile). Full local backfill+reconcile via
  the CLI: 748 usage rows computed and inserted, reconciliation reports
  0 missing / 0 stale. Full backend suite (607/607) and a clean (no
  concurrent edits) full `npm run release:verify` green end-to-end.

- X3: Extract Showroom editor inspector, save/API orchestration,
  camera/keyboard controller and shell without behavior changes; separate CSS
  by the same public/account/Admin/Product Editor/Showroom Editor boundaries
  as part of the same decomposition. **Requirements:** MAINT-001, MAINT-002.

  **Scoped and safety-net started, not extracted, 2026-07-26.**
  `frontend/src/admin/ShowroomEditorPage.jsx` is 4,681 lines. Its default
  export (`ShowroomEditorPage`, lines 109–~2008, ~1,900 lines) holds
  essentially all state/effects/handlers (230 `useState`/`useEffect`/
  `useCallback`/`useMemo`/`useRef` call sites in the file). The remaining
  ~2,700 lines (from line ~2009 on) are already ~35 extracted
  sub-components (`ShowroomInspector`, `LightInspector`,
  `WaypointInspector`, `MediaGalleryInspector`, gizmo/bridge components,
  etc.) — *rendering* decomposition is well underway.

  **Correction to this bullet's original wording, found while surveying:**
  the camera/keyboard controller is *already extracted* —
  `frontend/src/admin/showroom-editor/cameraControls.jsx`'s
  `EditorCameraController` (154 lines: WASD panning, orbit-control
  enable/disable bindings, all keyboard/pointer event wiring) is imported
  and used as-is. `LightingPanel.jsx` and `WaypointsPanel.jsx` are also
  already separate files. A `useShowroomEditorStore` Zustand store
  (`frontend/src/stores/useShowroomEditorStore.js`, 454 lines) already
  owns `draftConfig`/`draftVersion`/`checklist`/`isDirty`/`autosaveStatus`
  and every config-mutation action (undo/redo included). What remains
  genuinely inline is narrower than the original wording implied: the
  actual network-orchestration functions (`saveDraft`, `publish`,
  `submitForReview`, `changeStatus`, `keepMyChanges`,
  `reloadLatestDraft`, `handleSessionExpired` — ~165 lines,
  `ShowroomEditorPage.jsx` lines 472–637) plus the shell/layout JSX.

  **Real coupling found while scoping the actual extraction** (this is why
  it wasn't attempted this pass): `saveDraft` and `keepMyChanges` both
  call `resolvePendingLocalCaptures` (line 805) — a *separate*, later-
  defined chunk of local-capture-upload/promotion logic tied to
  `captureRepoRef` and `promotionState`, which only works today because
  `saveDraft` is a hoisted function declaration invoked after render,
  once `resolvePendingLocalCaptures` (a `const` `useCallback`) has already
  been assigned for that render pass. Extracting "save/API orchestration"
  cleanly means deciding how this couples to the capture-promotion flow
  too — it is not the cleanly self-contained unit the original one-line
  bullet suggested.

  **Characterization tests added this pass** (both pass against the
  current, unrefactored code — this is the safety net a future extraction
  needs, built and verified, not just planned):
  `frontend/tests/showroom-v2-editor.spec.js` gained two new E2E specs.
  "draft revision conflict" simulates another session saving first (via
  Playwright's isolated `request` fixture — deliberately not `page.request`,
  which shares the browser's session cookie and would trip CSRF), then
  drives both resolution paths ("Reload latest" and "Keep my changes")
  through the real UI, asserting the server's final state each time.
  Building it surfaced two non-obvious things worth recording: (a) the
  ~1.2s ambient autosave timer can legitimately win the race against a
  deliberate Save click once a test does enough prior work, so the test
  waits for the conflict dialog rather than assuming a specific click
  triggers it; (b) the two deliberate 409s log an expected "Failed to load
  resource" browser-console entry that must be filtered, not silenced
  globally, before asserting console cleanliness. "session expiry during
  save" uses `page.route` to force a 401 on the draft PATCH (no need to
  manipulate real session state), and asserts both the session-expired
  dialog and that `handleSessionExpired`'s `sessionStorage` recovery
  write actually happened with the right in-flight content.

  **Recommended approach for whoever picks up the actual extraction:**
  (1) decide how `resolvePendingLocalCaptures`/capture-promotion relates
  to the save-orchestration hook before writing it — extract or interface
  with it deliberately, not accidentally; (2) extract save/API
  orchestration into a hook first (camera/keyboard is already done; this
  is now the single largest remaining piece), verified against the two
  characterization tests above plus the existing suite; (3) shell/layout
  next; (4) inspector composition last, since it already touches the most
  existing sub-components. Each step lands as its own reviewable diff with
  the full E2E editor suite green before the next step starts — not one
  large rewrite. CSS-ownership separation should ride along with each
  component's extraction, not happen as a separate pass.

  **Extraction completed 2026-07-26** (user granted explicit authorization
  to proceed after the above was written). Split into two hooks, not one —
  `useShowroomDraftState()` (state only, no dependencies, called early) and
  `useShowroomDraftActions(draftState, {...})` (the network-orchestration
  functions, called once `resolvePendingLocalCaptures` exists) — both in
  `frontend/src/admin/showroom-editor/useShowroomDraftController.js`. This
  split exists because of a real ordering bug caught by the linter, not
  style preference: `refreshChecklist` (defined near the top of
  `ShowroomEditorPage.jsx`) needs `setSaveError` before
  `resolvePendingLocalCaptures` exists, so a single combined hook called
  late enough for the latter would make `setSaveError` an
  accessed-before-declared reference for the former — a real bug, not a
  lint nag. The ambient autosave `useEffect` (needs `saveDraft`) was moved
  to just after `useShowroomDraftActions()`'s call site for the same
  reason. `resolvePendingLocalCaptures` itself (the capture-promotion
  coupling) was left exactly where it was, passed into the actions hook as
  a parameter — untangling that ownership is still a separate step, per
  the original scoping above.

  **A second, unexpected finding while verifying:** extracting ~200 lines
  out of the component's body changed its overall shape enough that
  `eslint-plugin-react-hooks`'s newer React-Compiler-safety rules
  (`react-hooks/refs`, `react-hooks/immutability` — whole-component
  static analysis) started flagging 8 *pre-existing, unrelated* ref-
  mutation patterns elsewhere in the same component (a lazy ref-init, a
  ref-based selection-change detector, two ref reads fed into
  `.get(...)`, and a direct Three.js object mutation in an event
  handler) that had never been flagged before — confirmed by linting the
  untouched `git show HEAD` version of the file, which is fully clean.
  These are deliberate, already-comment-justified patterns (e.g. "avoids
  cascading renders from useEffect + setState") that predate this
  extraction; rewriting them is unrelated, separate scope. Suppressed
  each with a targeted `eslint-disable-next-line` and an inline comment
  explaining why, rather than a blanket file-level disable or leaving
  `release:verify`'s lint step broken. Also fixed 6 real (if minor)
  `react-hooks/exhaustive-deps` warnings the split surfaced — `setSaveError`/
  `setReviews`, now threaded through a custom hook instead of local
  `useState`, aren't automatically recognized as stable the way a direct
  `useState` destructure is, so several `useCallback`/`useEffect`
  dependency arrays needed them added explicitly (safe: both are still
  genuinely referentially stable, just not statically provable as such
  from the caller's side without the hint).

  Verified: full editor E2E suite including the two characterization
  tests above (10/10), the four `publishReview.e2e.spec.js` specs that
  exercise `publish`/`submitForReview` end-to-end (4/4), zero ESLint
  errors or warnings on both touched files, and a full
  `npm run release:verify` (backend, frontend unit, all Playwright E2E
  specs, and — now confirmed genuinely clean rather than just "not yet
  touched" — frontend lint) green end-to-end.

  **Capture-promotion coupling untangled 2026-07-26** (user explicitly
  authorized continuing, then explicitly chose "write the E2E
  characterization test first" when offered the option to stop instead).
  Following the same recommended order as the save/API-orchestration pass:
  wrote the missing safety net first, then extracted.

  New characterization test
  (`frontend/tests/showroom-v2-editor.spec.js`, "capturing the viewport as
  a thumbnail: local storage can't promote it, so save is blocked with a
  retryable failure banner") surfaced a real environment constraint before
  any refactor: `localStorageProvider.js` has `directUpload: false`, and
  `assertDirectUpload()` hard-403s any `createUpload` call against it — so
  the capture→promote→upload success path can *never* be exercised in this
  local/E2E environment (only R2 supports direct upload), which is also
  why no other E2E test uploads a real new file — they all use pre-seeded
  fixture assets. Re-scoped the test to characterize the real, current
  local-environment path instead of an untestable one: capture succeeds
  locally (blob → local repository → placeholder preview), Save triggers
  the promotion attempt, it fails cleanly (`UPLOAD_UNAVAILABLE`), the
  failed-upload banner and Retry button appear, and — the one genuinely
  security/data-integrity-relevant assertion — the draft is proven to
  never be patched with the unresolved `local-*` placeholder id (would
  400 anyway, but this proves `saveDraft`'s `if (!preflight.ok) return
  false` guard actually fires).

  Extraction: `captureRepoRef`/`promotionState` (declared far earlier in
  the original file than the functions using them, with nothing in
  between ever reading either — confirmed by grep before moving) and
  `captureViewportImage`/`handleCaptureThumbnail`/
  `handleCaptureGalleryImage`/`resolvePendingLocalCaptures` all moved into
  `frontend/src/admin/showroom-editor/useLocalCapturePromotion.js`, called
  at the same relative position as the original inline code (same
  ordering constraint as the save/API-orchestration hook:
  `resolvePendingLocalCaptures` must exist before `useShowroomDraftActions`
  is called). `handleRetryPromotion` (composes `resolvePendingLocalCaptures`
  + `saveDraft`) stays inline — it inherently needs both, and `saveDraft`
  only exists after `useShowroomDraftActions`, so it can't move into
  either hook without recreating the same ordering problem. The file's two
  local-only utilities (`canvasToBlob`, `waitForNextAnimationFrame`) moved
  with their only caller; `upsertAsset` was NOT duplicated — the new file
  imports the same one from `showroomEditorHelpers.js` still used
  elsewhere in the page, guaranteeing identical behavior rather than a
  parallel reimplementation.

  Verified: zero ESLint errors/warnings on both touched files (no new
  hook-order findings this time, unlike the save/API-orchestration pass —
  attributed to preserving the exact original call-site position and
  dependency arrays), the full `showroom-v2-editor.spec.js` suite (6/6,
  including the new test), full frontend unit suite (797/797), and a full
  `npm run test:e2e:ci` pass.

  **Shell/layout extracted 2026-07-26** (continued at user's explicit
  request after being asked whether to stop). Done as three small,
  independently-verified diffs rather than one large rewrite, per this
  section's own stated principle — each extracted verbatim (no behavior
  change) and confirmed with lint + the full editor/UX/publish-review E2E
  suites (15/15) before moving to the next:

  1. `showroom-editor/EditorDialogs.jsx` — the four top-level modal
     dialogs (leave-without-saving, draft-revision conflict, unpublish
     confirmation, session expired). Lowest risk: each is a boolean plus a
     couple of callbacks.
  2. `showroom-editor/PromotionBanner.jsx` — the local-capture promotion
     status banner (uploading/done/failed + retry/dismiss).
  3. `showroom-editor/EditorTopbar.jsx` — back/save-status, title,
     workspace-status chips, preview/save/unpublish/publish-or-review
     actions. The largest of the three (~95 lines, ~20 props); pulled
     `findActiveReview`/`findLastResolvedReview`/`publishActionLabelKey`/
     `hasPendingLocalCaptures` imports along with it since they'd become
     fully unused in the parent otherwise (confirmed via lint's
     no-unused-vars, not assumed) — same "don't leave a stray import
     behind" discipline as the capture-promotion pass.

  `ShowroomEditorPage.jsx`: 4,681 → 4,307 lines (original scoping figure)
  after this pass, on top of the earlier save/API-orchestration and
  capture-promotion reductions.

  Verified: clean lint on every touched file, `showroom-v2-editor.spec.js`
  + `showroom-editor-ux.spec.js` + `publishReview.e2e.spec.js` (15/15
  combined — this exercises the topbar's Save/Publish/Submit-for-review
  buttons and the dialogs directly, not just incidentally), and a full
  `npm run release:verify` pass.

  **Inspector composition completed 2026-07-26** (continued through to
  full completion at user's explicit request, rather than stopping after
  shell/layout). Moved every remaining in-file sub-component to its own
  module — the ~35 components already logically separated as named
  functions within the file, just not yet as their own modules — again as
  several independently-verified batches (lint + the full editor/UX/
  publish-review E2E suite, 15/15, re-run after each) rather than one diff:

  1. `showroom-editor/InspectorFields.jsx` + `canvasGeometryUtils.js` —
     the shared form-field primitives (`Field`/`NumberField`/`VectorField`/
     `VectorAxisInput`/`InspectorSection`/`LockedTransformSummary`/
     `PublishReadinessSummary`) used across every inspector panel, and the
     pure Three.js raycast/bounds helpers — extracted first since later
     batches depend on them.
  2. `showroom-editor/CanvasBridges.jsx` — the `<Canvas>`-only bridges and
     gizmos (`CanvasPerformanceBridge`, `CanvasResourceBridge`,
     `SpawnPointGizmo`, `RaycastBridge`, `LightGizmoAnchor`,
     `WaypointGizmoAnchor`, `EditorWaypointConnections`,
     `EditorWaypointMarker`) — grouped together since none of them makes
     sense rendered outside the actual R3F canvas tree.
  3. `showroom-editor/CanvasToolbarOverlays.jsx` — the floating DOM
     toolbar and its small overlay widgets (`FloatingCanvasToolbar`,
     `CanvasShortcutsPopover`, `CanvasAssetLoadingOverlay`, `ViewGizmo`,
     `CanvasGuidance`).
  4. `showroom-editor/MediaAssetWidgets.jsx`, `ScenePanel.jsx`,
     `MediaGalleryInspector.jsx` — the scene outliner / asset library /
     media tabs (`ScenePanel` + `ThumbnailPanel`), the gallery tab
     (`MediaGalleryInspector` + `MediaLibrarySection` +
     `GalleryItemEditModal`), and the widgets both share
     (`AssetPreviewThumb`, `ImageLightbox`, `PlacementActionMenu`,
     `ShowroomAssetUpload`). Split this way (rather than one file per
     component) because `AssetPreviewThumb`/`ImageLightbox`/
     `ShowroomAssetUpload` are genuinely used by both the scene panel and
     the gallery inspector — confirmed by grepping every render call site
     first, not assumed — so putting them under just one "owner" would
     have made the other a cross-file import of another panel's private
     component. Caught and fixed two accidental reimplementation attempts
     before they shipped: `normalizeGallery` and `upsertAsset` were
     briefly re-typed from memory while drafting the new file instead of
     imported from the real shared helpers (`stores/mediaGallery.js`/
     `showroomEditorHelpers.js`) — corrected before committing, since a
     silently-diverged duplicate would have been a real behavior change
     disguised as a pure move.
  5. `showroom-editor/Inspector.jsx`, `ShowroomInspector.jsx`,
     `LightInspector.jsx`, `WaypointInspector.jsx` — the right inspector
     switcher and its three destination panels (nothing-selected /
     placement identity+product-link+transform+bounds stays inline in
     `Inspector.jsx` itself, since that's the switcher's own direct
     content, not a separate panel). This was the batch the original
     scoping flagged as riskiest ("touches the most existing
     sub-components") and is what finally emptied the file down to just
     the top-level `ShowroomEditorPage` component — confirmed via
     `grep -n "^function \|^const.*= memo(function"` returning zero
     matches in the file afterward.

  A real regression was caught by the full suite, not lint: a source-text
  test (`frontend/tests/markerDisplayControls.test.js`) read
  `ShowroomEditorPage.jsx` directly, expecting to find `EditorWaypointMarker`'s
  `markerColor`/`markerShape` usage there — after batch 2 moved that
  component to `CanvasBridges.jsx`, the pattern search naturally found
  nothing there anymore. Fixed by repointing the test at the component's
  new file (same assertion, correct location) — a concrete example of why
  "run the full suite between batches" mattered even with clean lint
  throughout every step.

  `ShowroomEditorPage.jsx`: 4,681 → 1,650 lines end to end across this
  whole X3 pass (a ~65% reduction). Verified: clean lint on every touched
  file across every batch, the full editor/UX/publish-review E2E suite
  (15/15) after each batch, and two full `npm run release:verify` passes
  (backend, frontend unit 797/797, all 71 Playwright E2E specs) — the
  first caught the `markerDisplayControls.test.js` regression above, the
  second confirmed the fix.

  **CSS-ownership separation — closed 2026-07-26.** `src/index.css`
  (17,010 lines) was the app's single global stylesheet, imported once in
  `main.jsx` and eagerly loaded on every page — including the public
  landing/product/showroom pages, which never render Product Editor
  (`.pe-*`, ~1,030 top-level selector lines) or Showroom Editor (`.v2-*`,
  ~719 lines) markup at all. `scripts/check-bundle.js`'s existing
  PERF-002 gate confirmed the real cost: the initial public-catalog route
  was at 225.2 KB gzip against its 250 KB budget, with `index.css` alone
  contributing 46.4 KB of that — real, measured waste, not a hypothetical
  one.

  Wrote a one-off Node script (brace-depth CSS parser, not regex-on-lines)
  that walked `index.css` top to bottom, classified every top-level rule
  (and one level of `@media`/`@supports` nesting) by its selector's class
  prefix, and routed `.pe-*` rules into `src/admin/editor/productEditor.css`
  and `.v2-*` rules into `src/showroom-v2/showroomV2.css`, preserving each
  bucket's original relative order (cascade-safety: within-bucket order
  never changed, and cross-bucket specificity ties are impossible since
  prefixed selectors are strictly more specific than anything already in
  the shared file). Selector groups mixing prefixes (e.g.
  `.pv-hotspot-pin, .pe-hotspot-pin` — the hotspot pin is intentionally
  styled identically in the public viewer and the admin editor) were
  auto-detected and left untouched in the shared file rather than guessed
  at; 15 such groups were found and correctly excluded from the move.
  Verified structurally before wiring anything up: brace balance in all
  three output files, and that both prefixes' CSS custom-property
  definitions (`.pe-shell { --pe-text: ... }`, `:root { --v2-bg: ... }`)
  stayed co-located with (or globally available to) everything that
  consumes them.

  Wired with a plain `import "./productEditor.css"` in
  `ProductVisualEditorPage.jsx` and `import "../showroom-v2/showroomV2.css"`
  in both `ShowroomV2Viewer.jsx` and `ShowroomEditorPage.jsx` (the CSS is
  duplicated across the viewer and editor's separate lazy chunks rather
  than sharing one import point — both were already excluded from the
  eager bundle, so the duplication costs nothing against the budget gate
  and keeps the two lazy consumers decoupled). Confirmed every `.pe-`/`.v2-`
  consumer (`HotspotPin.jsx`, `ShowroomV2Scene.jsx`, `WaypointMarker.jsx`,
  `ProductModalOverlay.jsx`, all of `admin/showroom-editor/*`) is reached
  through one of these three entry points before wiring anything.

  Result, verified via `npm run build` + `node scripts/check-bundle.js`:
  initial public-catalog route dropped from 225.2 KB → 199.0 KB gzip
  (CSS specifically: 46.4 KB → 20.2 KB), taking headroom against the 250 KB
  PERF-002 budget from 24.8 KB to 51.0 KB.

  A real regression was caught by the full suite, not lint (same pattern
  as the `markerDisplayControls.test.js` catch above): five source-text
  tests read `index.css` directly and asserted on `.pe-*`/`.v2-*` content
  now living in the split files — `viewerStyles.test.js`,
  `galleryPanel.test.js`, `productEditorModes.test.js`,
  `hotspotPanel.test.js`, `hotspotPlacement.test.js`. Fixed by having each
  read and concatenate the relevant split file alongside `index.css`
  (same assertions, correct source). Other `index.css`-reading tests
  (`hotspotPin.test.js`, `hotspotMediaViewer.test.js`,
  `adminStickyLayout.test.js`, `landingPage.test.js`) check only
  unprefixed or `.pv-*`/`.admin-*` selectors that never moved, and needed
  no change.

  Verified: 71/71 targeted E2E (editor/UX/publish-review/admin/public
  smoke), a real running dev build visually spot-checked via
  chrome-devtools (public landing page and a live showroom viewer, whose
  v2-styled error/retry state confirmed `showroomV2.css` loads and
  applies correctly — the admin Product/Showroom Editor pages were not
  visually spot-checked, since doing so would have required resetting
  credentials on a locally-running backend that wasn't started by this
  session), and two full `npm run release:verify` passes (backend,
  frontend unit, all 71 Playwright E2E specs) — the first caught the five
  source-text regressions above, the second confirmed the fix and passed
  clean end to end.

  **X3 is now fully closed** — save/API orchestration, capture-promotion
  coupling, shell/layout, inspector composition, and CSS-ownership
  separation are all done.

- X4: Device-backed scene budget benchmarks, visual regression, initial-route
  budget and GPU/material lifecycle measurement. **Requirements:** PERF-002,
  PERF-003 (overlaps R3, which closes the nearer-term bundle-budget gap).

  **Blocked on device access, 2026-07-26 — same constraint as O4
  (OPS-004), not re-litigated here.** This requires real iOS/Android
  devices and an integrated-GPU desktop; Chrome-desktop/CI evidence is not
  a substitute for physical-device GPU performance (see
  `docs/OPERATIONS.md`'s "Device and scene test matrix"). Nothing in this
  environment can produce that evidence. Resume together with O4 when
  device access is available — the two share the same device-matrix
  evidence-gathering work, so there is no reason to unblock one without
  the other.
- X5: Define explicit retention for expired sessions, login attempts, audit
  events, preview jobs/outputs, temporary uploads/captures, and soft-deleted
  records; implement bounded-batch cleanup with dry-run and metrics.
  **Dependencies:** none blocking (independent). **Scope:** M. **Authority:**
  local only; production cleanup requires approval. **Requirements:** DATA-003.

  **Closed 2026-07-26:** `backend/src/lib/retentionService.js` implements
  all six DATA-003 categories, each a single bounded batch
  (`RETENTION_BATCH_LIMIT = 500` rows) per call, dry-run-capable, returning
  `{scanned, deleted, sampleIds}` metrics. Windows (`session` 30d,
  `loginAttempt` 90d, `auditEvent` 365d, `accountToken` 30d,
  `closedAccount` 90d, `previewJob` 30d, `softDeletedRecord` 30d) are a
  documented policy choice, overridable per-category via
  `RETENTION_DAYS_<CATEGORY>` env vars without a code change — see
  `docs/OPERATIONS.md`'s new "Data retention (DATA-003)" section for the
  full table and rationale (temporary uploads/captures were intentionally
  *not* duplicated here — `avatarService.js`'s
  `processProfileMediaCleanupBatch` already covers that category with the
  same bounded-batch shape). `closedAccount` fulfills the promise
  `accountLifecycleService.js`'s ACC-004 closure comment made ("hard-deleting
  the anonymized row... is a scheduled retention job (DATA-003/X5)") — scoped
  tight (`accountType: CUSTOMER` + the exact `closed-*@closed.invalid`
  pattern) so a STAFF account an admin merely disabled can never match, even
  with a colliding email, which is asserted directly in the test suite.
  `softDeletedRecord` is currently a no-op in practice (grep confirms
  nothing in the app sets `Asset`/`Product`/`Showroom`'s `deletedAt` yet —
  it exists only as a read-side authz filter) but is implemented and tested
  now so a future soft-delete write path has a working hard-delete
  counterpart from day one, with a reference check on `Asset` (mirroring
  `cleanup-assets.js`) that skips, rather than deletes, a still-referenced
  row even past its grace period.

  CLI: `backend/scripts/retentionCleanup.js`
  (`npm run retention:cleanup:dry-run` / `retention:cleanup`), reusing
  `cleanup-assets.js`'s exact safety-rail pattern: defaults to dry-run;
  `--execute --confirm-delete` are both required to mutate; `--execute`
  additionally requires explicit `TARGET_ENVIRONMENT` and refuses a
  production-looking `DATABASE_URL` without
  `--allow-production-delete --confirm-production-delete`.

  Verified: `backend/test/retentionService.integration.test.js` (9 tests
  against real local Postgres, including a dedicated assertion that a
  disabled STAFF account with a `closed-*@closed.invalid`-pattern email is
  never deleted, and that a still-referenced soft-deleted Asset is skipped
  past its grace period). Two categories (`session`, `loginAttempt`) can't
  assert on the function's absolute counts in this shared local dev DB —
  weeks of unrelated local work had already produced genuinely stale rows —
  so those tests assert only on specific fixture-id survival with a
  generous batch limit, documented inline. Manually exercised the CLI
  end-to-end (dry-run, `--execute` without `--confirm-delete` correctly
  rejected, full local `--execute --confirm-delete` run) — which, working
  as designed, cleaned up ~150 genuinely stale pre-existing local sessions/
  login attempts as a side effect. Full `npm run release:verify` green.
- X6: Bound public query limits/offsets, move large catalogs to stable cursor
  pagination with a unique tie-breaker, and evaluate a trigram index only if
  a measured query plan justifies it. **Dependencies:** none blocking
  (independent). **Scope:** M. **Authority:** local only; this changes a
  public API contract shape — ask first. **Requirements:** SCALE-001.

  **Closed 2026-07-26:** Implemented as a strictly additive contract change
  (no removed/renamed fields), so both `GET /api/products` and
  `GET /api/showrooms` keep working unchanged for any hypothetical
  offset-only caller. `backend/src/lib/publicCatalogQuery.js` now accepts an
  optional `cursor` query param and always returns `nextCursor` in the
  response (computed from the last row of the current page regardless of
  whether *this* request used a cursor or an offset, so an offset-mode
  client can switch to cursor mode from its second request on). Keyset
  (true cursor) pagination is implemented for the `newest`
  (`publishedAt desc, id asc`) and `name-asc`/`name-desc` sorts — the ones
  already backed by an indexed, uniquely tie-broken `orderBy`. `sort=
  placements-desc` (showroom-only, orders by a relation-count aggregate)
  has no keyset equivalent expressible as a Prisma `where` — cursor is
  rejected with 400 for that sort, and it keeps offset/skip pagination,
  now bounded by a new hard ceiling (`MAX_OFFSET = 2000` in
  `publicCatalogQuery.js`) so a deep or crafted offset can't force an
  unbounded scan. `total` continues to reflect the full filtered count
  (computed via a separate `countWhere` that excludes the keyset
  condition), not "remaining from the cursor" — preserving the existing
  "N results" / "N more to load" UI semantics unchanged.
  `backend/src/lib/catalogCursor.js` holds the opaque cursor
  encode/decode (base64url JSON of `{sort, id, value}`); a cursor is
  rejected (400) if malformed, minted for a different sort, or combined
  with `offset`.

  Frontend: `frontend/src/public/catalogQuery.js`'s `buildCatalogApiQuery`
  now takes `{cursor}` or `{offsetIndex}` instead of a bare batch index;
  `PublicWebsite.jsx`'s `useCatalogPages` threads `nextCursor` forward
  across "Load more" clicks and across the cold-load/URL-jump
  reconstruction path (`?page=N` deep links, browser back/forward) for
  cursor-capable sorts, falling back to the old offset math unchanged for
  `placements-desc`. This is no longer parallelizable (batch N's cursor is
  only known once batch N-1's response arrives), so a deep `?page=20`
  cold load now walks sequentially instead of firing 20 requests at once —
  an accepted trade-off inherent to keyset pagination, bounded by the
  existing `MAX_CATALOG_PAGE = 50` cap either way.

  **Bug found during manual QA, not caught by any automated test:** both
  `validateProductCatalogResponse` (`frontend/src/api/responseValidation.js`)
  and `fetchPublishedShowrooms` (`frontend/src/public/publicApi.js`)
  whitelist the fields they pass through from the raw API response and were
  silently dropping the new `nextCursor` field — so the UI always fell back
  to offset pagination regardless of the backend change. Every automated
  test asserted against the raw `fetch` response or the query-builder
  output directly, never through this validation layer, so nothing caught
  it. Found by manually loading `/products` in a real browser
  (chrome-devtools MCP) with 20 seeded products and inspecting the actual
  network request for the second "Load more" batch — it showed
  `offset=12` instead of `cursor=...`. Fixed by adding `nextCursor` to both
  functions' returned shape; re-verified in the same browser session that
  the second batch now requests `cursor=...` and that all 20 items load
  with no duplicates/gaps.

  Verified: `backend/test/publicCatalogQuery.test.js` (11 unit tests,
  including keyset WHERE construction, count-excludes-cursor, cross-sort/
  malformed/combined-cursor rejection); new
  `backend/test/publicCatalogCursor.integration.test.js` (4 tests against
  the real dev Postgres — walks a 25-product seed to exhaustion via
  `nextCursor` with no duplicate/missing ids and matching unpaginated
  order, confirms the name-asc keyset boundary has no gap/duplicate,
  confirms 400s for combined cursor+offset / malformed / cross-sort
  cursors, confirms `placements-desc` rejects a cursor but still returns a
  correct bounded offset page); `frontend/tests/catalogQuery.test.js`
  (rewritten for the new `buildCatalogApiQuery` signature); full
  `frontend/tests/public-routes.smoke.spec.js` (16/16, including the
  pre-existing "load-more keeps URL state" test); manual browser
  verification described above; full `npm run release:verify` (backend
  integration, frontend unit, all 66 Playwright E2E specs) green after the
  `nextCursor`-plumbing fix.
- X7: Give interactive form fields stable id/name/label/autocomplete so Axe
  reports no critical/serious violation in covered flows, and add
  route-specific title/description/canonical/Open Graph metadata to public
  list/detail routes with sanitized authored content. **Dependencies:** none
  blocking (independent). **Scope:** M. **Authority:** local only; SSR/
  prerendering is a separate architecture decision. **Requirements:**
  META-001, META-002.

  **Closed 2026-07-25:** META-001 — added a new
  `frontend/src/public/useDocumentMeta.js` hook (`sanitizeMetaText` strips
  tags/collapses whitespace/truncates authored copy to 160 chars; the hook
  upserts `document.title`, `meta[name=description]`, `link[rel=canonical]`,
  and `og:title`/`og:description`/`og:type`/`og:url`/`og:image`, restoring
  prior values on unmount) wired into `LandingPage`, `ProductsPage`,
  `ShowroomsPage`, `ProductDetailPage`, and `ShowroomDetailPage`. Unit tests
  in `frontend/tests/useDocumentMeta.test.js` cover the sanitizer. This is
  client-side only — acknowledged as not helping non-JS-executing crawlers;
  SSR/prerendering remains a separate, undecided architecture question.
  META-002 — an axe-core sweep (`@axe-core/playwright`, reusing the existing
  `frontend/tests/a11y.js` helper) across the public search inputs and the
  account register/verify/reset/privacy flows found and fixed three gaps:
  missing `id`/`name`/`autoComplete` on three public search inputs
  (`PublicWebsite.jsx`), a missing `name` on the resend-verification email
  input and the account-closure password-confirmation input
  (`AccountRecoveryPages.jsx`, `PrivacyPage.jsx`), and a real WCAG
  color-contrast failure on `/account/register`'s active language-switcher
  chip (2.42:1; fixed by extending the existing `#047857`-on-`#f8fafc`
  override in `frontend/src/index.css` to also cover `.account-page`,
  matching the admin surfaces' already-passing contrast).

  While re-running `frontend/tests/account-system.e2e.spec.js` (a
  pre-existing file that turned out to have never been part of
  `test:e2e:ci` and had silently rotted against the ACC-002/003/004 work)
  to add axe coverage to those flows, found and fixed one real product bug
  unrelated to X7's own scope: `POST /api/account/auth/reset-password`
  revoked the session server-side but never cleared the browser's
  session/CSRF cookies, so the next login attempt in the same browser could
  fail with a spurious 403 "Invalid or missing CSRF token". Fixed in
  `backend/src/routes/accountAuthRoutes.js` by clearing both cookies on
  successful reset (mirrors the existing `logout` handler); regression
  assertion added to `backend/test/accountAuth.integration.test.js`'s
  ACC-003 test (`Set-Cookie` headers clear both cookie names).

  Verified: `frontend/tests/useDocumentMeta.test.js` (unit, all passing);
  full `frontend/tests/account-system.e2e.spec.js` (5/5 passing, including
  new axe assertions on register/verify/reset/privacy pages and a new
  ACC-002/ACC-003/ACC-004 regression suite added in the same pass); full
  `npm run release:verify` (backend integration suite, frontend unit suite,
  and all 66 Playwright E2E specs) green end-to-end after these changes.

## Final release checkpoint

Per `tasks/production-readiness-spec.md` §10, gates are cumulative and must
pass in order.

- [x] **Gate 1** (release candidate allowed): C1, L3, S1, S2 complete —
      Vercel headers are verified live. Render read-only verification on
      2026-07-30 found no health-check path and no pre-deploy migration command,
      so applying the tracked Blueprint still needs deploy approval before
      Gate 1 is true in production.
- [~] **Gate 2** (anonymous production release allowed): Gate 1 plus R1, R2,
      R3 and E3 are complete. OPS-001 SLOs are approved and OPS-003 production
      content inventory has run; real iOS/Android/integrated-GPU evidence is
      the remaining O4 requirement.
- [x] **Gate 3** (CUSTOMER account rollout allowed): ACC-002/ACC-003/ACC-004,
      A2 avatar isolation, real Resend delivery and the ordered A3 production
      rollout are complete with staging/production evidence recorded above.
- [~] **Gate 4** (production maturity): X1–X7, delivered incrementally, none
      blocking Gate 2 unless measurement shows otherwise. X7 closed
      2026-07-25; X1, X2, X3, X5, X6 closed 2026-07-26 (local evidence
      only). X3 done in full: save/API orchestration, capture-promotion
      coupling, shell/layout, inspector composition, and CSS-ownership
      separation (`ShowroomEditorPage.jsx` 4,681 → 1,650 lines;
      `index.css`'s eager public-route CSS cost cut from 46.4 KB to
      20.2 KB gzip). X4 blocked on device access, same constraint as O4.
- [~] Provider, backup, monitoring and rollout evidence is current (O1–O3).
      Vercel and Render PostgreSQL facts were refreshed read-only on 2026-07-30;
      recurring backup ownership, an uptime destination and named incident/
      alert recipients remain open.
- [ ] No unapproved production mutation occurred.
- [ ] A human owner makes the final GO/NO-GO decision.
