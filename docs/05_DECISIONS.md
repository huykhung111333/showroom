# Decisions

Last consolidated: 2026-07-18.

## Architecture Decision Records

Larger architectural decisions live as standalone ADRs under `docs/adr/` and are
linked here:

- [ADR 0001 — Snapshot / projection contract](adr/0001-snapshot-projection-contract.md) (Proposed; plan T22)
- [ADR 0002 — AssetUsage projection](adr/0002-asset-usage-projection.md) (Proposed; plan T17)

## 2026-07-18 - CUSTOMER Accounts Extend, But Do Not Dilute, STAFF Identity

Status: Accepted (`docs/16_USER_PROFILE_SYSTEM_SPEC.md`).

`User.accountType` is the immutable STAFF/CUSTOMER boundary. Both account types
reuse hashed server-side sessions and owner-only profile/avatar/security APIs,
while CUSTOMER auth and library routes reject STAFF and every Admin router rejects
CUSTOMER before its handler. Frontend route guards are convenience only.

CUSTOMER favorites and recent history store target IDs, not public URLs, and list
only currently published targets. History is private, opt-in, and its disable
operation locks the profile row so concurrent viewer writes cannot recreate rows
after deletion. Avatars store safe private relative keys, are re-encoded, and do
not enter the public Asset/Worker lifecycle.

Impact: the five account feature flags default false and are the rollback lever;
flag disable hides routes/navigation but never deletes customer data. Email
verification/reset, OAuth, MFA, export, closure, and account-type conversion remain
separate reviewed programs.

## 2026-07-15 - Admin Console Moves From Dark-Only To Dual-Theme

Status: Accepted (Phase 1 of `docs/14_ADMIN_CONSOLE_REDESIGN_PLAN.md` /
`SPEC.md`).

The round-1 Admin redesign (`docs/13_ADMIN_UI_REDESIGN_PLAN.md`) shipped a
single dark-neutral + emerald palette (`--adm-*` tokens in `index.css`,
admin.css comment header "dark neutral + emerald design system"). The
big-bang Admin Console redesign supersedes that: `--adm-*` tokens now branch
on a `data-admin-theme="light"|"dark"` attribute (`frontend/src/admin/theme.js`
resolves `system|light|dark` from `localStorage` + `prefers-color-scheme` and
applies the attribute before first paint), with light values chosen for the
same AA-contrast bar as the existing dark palette. This does **not** change
the earlier "Public Site Stays Light-Only" decision below — that one governs
`--public-*` tokens and is unaffected; Admin and Public remain separate token
systems.

Impact: any admin screen work must map colors through `--adm-*` tokens (never
hard-coded hex) so it renders correctly in both themes; hard-coded literals
that survived round-1 are being fixed opportunistically as each screen is
touched (Phase 1 fixed the ones that would have rendered illegibly in light
mode — see `SPEC.md` § 3.3/5.1 for the audit).

## 2026-07-13 - Source Audit Remediation Policies Are Locked

Status: Accepted.

Tenant ownership and authorization:

- An organization actor with content-write permission may duplicate an own-org
  or shared Product; the copy belongs to that actor's organization.
  `ORG_VIEWER` cannot duplicate. A system actor preserves the source owner, and
  a shared source remains shared. Changing the destination organization needs
  an explicit future API with validation and audit.
- A duplicate records the real actor in `createdByUserId` and emits bounded
  audit metadata containing the source Product, new Product, and destination
  organization; snapshots, URLs, tokens, and other sensitive values are not
  copied into audit metadata. Only the test-only legacy actor may have no user
  attribution.
- Copied or client-supplied references are revalidated against the destination
  owner. Same-org and shared references are allowed; cross-org or deleted
  references reject the whole operation instead of being stripped. For a
  Product **duplicate**, this is a draft-copy boundary rather than a publish
  boundary: a resolved model Asset must be `MODEL`; a resolved gallery Asset
  must be `IMAGE`; resolved thumbnail and hotspot-media Assets require tenant
  scope only. A key-only gallery or hotspot-media reference with no Asset row
  is retained. Duplicate intentionally does not require `READY`; Product
  publish remains the boundary that enforces asset readiness and full publish
  validation.
- Cross-org root reads and references return `404`; a denied mutation on an
  already identified root returns `403`; kind/lifecycle conflicts use the
  existing validation or `409` contract.
- Disabling an organization revokes sessions for member-only users. Users with
  a system role keep their session and system permissions but receive no
  permissions from the disabled membership. Re-enabling does not resurrect a
  revoked session.

Correctness, lifecycle, and scale:

- Product draft concurrency uses a monotonically increasing integer revision.
  Clients send the expected revision and stale writes return `409`; rollout is
  backward-compatible before the field becomes mandatory.
- Legacy preview tokens with no expiry are rotated at cutover and replaced with
  tokens having a seven-day TTL. Existing expiring tokens keep their current
  expiry. Invalid and expired Product/Showroom preview tokens both return `404`.
- Admin Asset listing uses bounded offset pagination with mandatory default and
  maximum limits. Cursor pagination is deferred until telemetry justifies it.
- AssetUsage is maintained synchronously in the same PostgreSQL transaction as
  relevant mutations, with idempotent backfill and reconciliation. It does not
  become the sole delete guard until parity is demonstrated.

Release and performance:

- Optimistic Product draft revision (T8) and atomic Product approval (T10) are
  blockers for multi-tenant production when concurrent editing or publish
  approval is enabled. A release without them must disable those flows and
  record the residual risk explicitly.
- Performance baselines use a mid-tier public mobile device (at least 4 GB RAM,
  WebGL2, approximately 390x844) and an operator desktop/laptop (4 CPU cores,
  8 GB RAM, integrated GPU, 1920x1080), covering the latest two stable versions
  of Chrome/Edge and corresponding Safari versions. Scene and bundle thresholds
  require measurements on this matrix before becoming hard limits.

Reason: these choices default to tenant isolation and non-disclosure, preserve
system operations without implicit ownership changes, and choose the simplest
bounded/transactional contracts that fit the current PostgreSQL Admin MVP.

Impact: T2-T10 and the later Asset/AssetUsage/performance tasks no longer need
policy discovery for these points. Implementation still requires reproduction
tests, migrations where specified, and normal review gates.

## 2026-07-13 - Public Site Stays Light-Only

The public editorial theme (`--public-*` tokens in `index.css`) has no
dark-mode variant, even though the app root declares `color-scheme: light
dark` for the rest of the app.

Reason: an earlier attempt at a darker, "3D-first" public catalog surface was
started and abandoned (dead i18n keys like `toolbarDarkMode`, `heroPanelTitle`
referenced a demo-only dark catalog panel that was never wired up); the
current editorial light theme is the intentional design direction.

Impact: do not reintroduce partial dark-mode work for `/`, `/products`, or
`/showrooms` without a full design pass across the `--public-*` token set.
The dead i18n keys from the abandoned attempt were removed.

## 2026-07-13 - Public Catalogs Use Paginated Envelopes

Public routes outside Admin and full-screen viewers use one light,
Unicode-safe editorial design system. Product and showroom list endpoints
return `{ data, total, limit, offset }` and validate allowlisted query state at
the API boundary. Catalog view, filters, sorting, and load-more depth remain in
the URL. The product envelope is an intentional breaking contract change;
in-repo clients, smoke scripts, validation, tests, and documentation migrate
together.

## 2026-06-13 - Selectable Local Or R2 Storage

Business routes use one storage-provider contract selected at startup by
`STORAGE_PROVIDER`.

Reason: preserve local development and rollback safety while enabling R2 for
durable production assets.

Impact: local storage is single-instance and not horizontally durable. R2 mode
requires backend-only credentials, CORS, lifecycle cleanup, and Worker setup.

## 2026-06-13 - Relative Asset Keys Are Canonical

Persist safe relative keys and resolve public URLs in API serialization.

Reason: avoid coupling database records to public domains or storage providers.

Impact: full URLs, traversal, backslashes, and unsafe path segments are invalid.

## 2026-06-13 - Keep Legacy Asset Key Columns During Rollout

Keep `Product.modelUrl` and `Environment.hdrUrl` during the current Asset
relation rollout.

Reason: allow backward-compatible deployment and rollback.

Impact: writes must preserve mirrors until a future migration removes legacy
columns. Do not remove them without confirming production Asset relation
coverage and rollback requirements.

## 2026-06-13 - Validate Before Publish Or Default

Products publish only with complete valid config and a READY MODEL Asset.
Default Environment selection requires a READY HDR Asset.

Reason: public scenes must not point at missing or invalid assets.

Impact: lifecycle actions can return validation errors even when basic CRUD
writes succeeded.

## 2026-06-13 - Direct Uploads Bypass Backend File Transfer

Browser uploads go to R2 staging through presigned conditional PUTs. Backend
validates and promotes final objects afterward.

Reason: large GLB/HDR files should not be buffered through the API process.

Impact: interrupted staged uploads require lifecycle cleanup. R2 credentials
must be tightly scoped and never exposed to the browser.

## 2026-06-13 - Complete Fallback Bundles

On public API failure, use complete local fallback product/environment bundles
instead of mixing partial API and fallback records.

Reason: variants, hotspots, tours, and environment references must remain
internally consistent.

Impact: fallback content may be stale, but it should not be structurally broken.

## 2026-06-14 - Runtime Admin Auth No Longer Uses Shared Browser Keys

Current non-test Admin auth is username/password -> httpOnly session cookie
plus CSRF token.

Reason: the shared API key in browser localStorage was inadequate outside test
fixtures.

Impact: production/staging automation should use `ADMIN_USERNAME` and
`ADMIN_PASSWORD` through the shared `adminClient`. The legacy API key path is
test-only and must not be extended. JWT Bearer auth was removed after the
session path passed the release gate.

Update (2026-07-09): real identity, org-scoped roles, session revocation, and
individual audit attribution shipped as the account system MVP
(`docs/08_ACCOUNT_SYSTEM_SPEC.md`), deployed to production. Future: MFA, SSO,
and email invite/reset remain before broad external operator onboarding.

## 2026-06-14 - Showroom-Specific Editor, Not Three.js Editor Fork

Build a focused Showroom editor inspired by selected Three.js Editor UX
patterns. Do not fork, embed, or brand as Three.js Editor.

Reason: Showroom needs product/asset/lifecycle/working-copy contracts, not a
general-purpose scene editor.

Impact: `THREE.Scene` is a render representation. PostgreSQL snapshots remain
the source of truth.

## 2026-06-14 - Showroom V2 Space Types Are Explicit

`spaceType` is stored explicitly as `INFINITE_STUDIO`, `BOUNDED_ROOM`, or
`TEMPLATE`. It is not inferred from `roomTemplateId`.

Reason: room behavior, validation, and editor/viewer rendering need one clear
contract.

Impact: `TEMPLATE` requires a room template. `INFINITE_STUDIO` and
`BOUNDED_ROOM` reject `roomTemplateId`.

## 2026-06-14 - Showroom Publishing Is Database-Transactional

Publishing a working copy validates first, then atomically replaces live
database fields/placements and upserts `ShowroomPublishedConfig` in one Prisma
transaction.

Reason: PostgreSQL is authoritative for showroom configuration, while R2 stores
binary assets only.

Impact: normal Save never writes R2 (Showroom V2 has no thumbnail feature).

## 2026-07-02 - Publish Retains The Working Copy; Lifecycle Is A Status Endpoint

Publish does NOT delete `ShowroomDraft` (an earlier note said it did; that was
never implemented). The draft is retained so the draft snapshot equals the
published snapshot right after publish and the editor keeps working. All
post-publish lifecycle changes go through `POST /api/admin/showrooms/:id/status`,
which enforces an allow-list (`PUBLISHED↔UNLISTED`, `PUBLISHED/UNLISTED→DRAFT`,
`{DRAFT,PUBLISHED,UNLISTED}→ARCHIVED`, `ARCHIVED→DRAFT`) and re-creates an
editable draft on restore-to-draft if one is missing. Publishing DRAFT still goes
through `/publish` (which validates), never the status endpoint.

Reason: the audit found no way to take a published showroom offline; a single
guarded transition endpoint restores the documented
`DRAFT → PUBLISHED ↔ UNLISTED → ARCHIVED` lifecycle without a schema change.

Impact: publish validation now also blocks on a non-READY / non-PUBLIC selected
HDR environment. The public direct-ID route still returns 404 for `UNLISTED`
(pre-existing); broadening that is deferred pending a product decision.

## 2026-06-15 - Local Product Imports Use IndexedDB And Promotion Saga

Browser-local GLB files use IndexedDB for same-browser recovery and are promoted
through existing Asset upload and Product creation APIs before snapshot save.

Reason: memory-only loses work, localStorage is unsuitable for blobs, and
automatic temporary server upload before user intent adds cleanup/privacy risk.

Impact: snapshots must never contain local-only product IDs. Partial promotion
success is retained and retryable.

## 2026-06-15 - Session-Only Editor Safety State

Placement lock, sort order, reset baselines, and skip-reset-confirmation are
editor/session state, not persisted business data.

Reason: cross-session semantics are not product-approved and persisted fields
would expand API/schema surface prematurely.

Impact: these states support authoring ergonomics but do not affect public
showroom data.

## 2026-06-28 - Admin Catalogs Optimize For Operational Density

Assets, environments, and audit events use dense desktop catalog screens with
shared search/filter/table idioms, icon-first row actions, and modal editing.

Reason: operators need to inspect many storage resources, environment configs,
and audit rows quickly without marketing-style layout overhead.

Impact: mobile-specific Admin layouts are deferred. High-volume screens should
prefer fixed shell regions and internal scroll containers so filters and action
bars remain visible.

## 2026-06-28 - New Admin Asset Uploads Use Flat R2 Prefixes

New Asset uploads from `/admin/assets` generate keys under `models/`,
`environments/`, or `images/` without product-slug subdirectories.

Reason: the current R2 bucket layout stores web resources as flat files under
top-level resource prefixes.

Impact: existing `products/` assets remain visible in the catalog for legacy or
real stored resources, but the Admin Asset upload flow does not create new
`products/{slug}/...` keys.

## 2026-06-29 - Guided Waypoints Stored As Untyped roomConfig JSON, Not New Tables

Waypoints and their connection graph live entirely inside
`roomConfig.navigation` (Json), with no Prisma migration.

Reason: `roomConfig` already flows through draft autosave, publish
snapshotting, and live-field copying with no schema involved, exactly like
`spawnPoint`. Waypoints only ever reference each other (not other entity
tables), and expected graph size is small, so the relational-table design
considered during ideation was unnecessary complexity once this draft→publish
flow was confirmed.

Impact: no migration to write or roll back. Publish-time validation
(`validateShowroomDraftForPublish`) is the only place waypoint shape is
checked; the draft-patch endpoint accepts it as opaque JSON like every other
`roomConfig` field.

## 2026-06-29 - Guided Waypoints Is A Second, Mutually Exclusive Navigation Mode

`roomConfig.navigation.mode` is `free_roam` or `guided_waypoints`, chosen once
per showroom; no hybrid mode exists.

Reason: avoid doubling the design/test surface for a feature that has not yet
shipped or been validated with real usage. Existing showrooms with no
`navigation` key are unaffected and default to `free_roam`.

Impact: a hybrid free-roam-with-suggested-waypoints mode is explicitly out of
scope; revisit only after Guided Waypoints has real usage data.

## 2026-06-29 - Waypoint Look-Around Is Automatic Interpolation, Not Per-Edge Authored Keyframes

While the camera glides between two waypoints, facing yaw eases from the
source waypoint's `facingYaw` to the destination's, with an optional sine sway
layered on top (tapered to zero at both ends). Admins do not author a
look-direction per connection.

Reason: per-edge keyframes would require authoring effort proportional to
graph size (every connection, not every waypoint) for a "head turning" effect
that automatic interpolation over data the admin already enters (`facingYaw`
per waypoint) achieves with zero additional authoring.

Impact: the look-around effect is generic per edge, not directorially
tunable per connection. The sway curve (`headSwayIntensityDeg`/
`headSwayFrequency`) is the least-proven part of the feature and was
confirmed acceptable by manual review; revisit if feedback suggests otherwise.

## 2026-07-01 - Ceiling Lights Stored In lightingConfig JSON

Invisible showroom ceiling lights live in `lightingConfig.ceilingLights`
instead of a new table. Editor markers/helpers are authoring affordances only;
public viewers render the light contribution without visible light objects.

Reason: the existing draft autosave and publish snapshot flow already treats
`lightingConfig` as JSON, and the expected light count is small. Keeping the
MVP in JSON avoids a migration for editor-only authoring metadata.

Impact: publish validation emits warnings for excessive or malformed lights
but does not block publish. Revisit a relational model only if lights later
need shared presets, analytics, or asset references.

## 2026-07-10 - Product Catalog Opens Quick 3D Preview Before Detail

Public `/products` catalog cards open a 3D quick-view modal represented by the
shareable query state `/products?preview=:id`. The modal is intentionally
minimal: product name, close, full-viewer link, and the 3D canvas. Product Detail
and full viewer routes remain available at `/products/:id` and
`/products/:id/view`.

Reason: catalog browsing should support fast visual inspection without forcing a
detail-page hop, while preserving the full viewer for heavier controls such as
hotspots, panels, gallery, screenshot, fullscreen, and sharing.

Impact: card clicks on `/products` no longer navigate directly to detail.
Opening the full viewer from the modal pushes a new history entry so browser
Back returns to the same quick-view modal and preserves the catalog query.
Closing the modal then returns to the catalog with the query intact.

## 2026-07-11 - Showroom Catalog Stays Compact For Large Counts

Public `/showrooms` uses a compact catalog surface rather than an editorial
one-showroom-per-row layout. Cards keep a showroom-specific treatment and show
space type, placement count, description, a detail link, and a separate
`/showrooms/:id/enter` CTA.

Reason: expected showroom counts can become large, so browsing needs quick
scanning, filtering, and comparison more than long-form visual storytelling.
Showrooms still need to feel distinct from products, but the distinction should
come from metadata and CTA behavior rather than oversized rows.

Impact: `/showrooms` remains optimized for catalog browsing. The detail route
continues to provide context, while the enter CTA starts the heavier V2 viewer
explicitly.

## 2026-07-11 - Hotspot Schema V2 Needed No Prisma Migration

New hotspot fields (`marker.style`, `focus.easingId`, `action.media`,
`action.richBody`, `layerId`, object `visibilityRule`) live entirely inside
`ProductPublishedConfig.configSnapshot`, verified to round-trip losslessly
through publish before any code was written. The relational `Hotspot` table
is kept unchanged as a lossy write-projection used only for cross-entity
references (tour step `hotspotId`).

Reason: matches the same pattern already established for Showroom V2's
`roomConfig.navigation` waypoints and `lightingConfig.ceilingLights` — a
snapshot-JSON field that already flows through draft autosave and publish
with no schema involved is the right place for authoring data that doesn't
need relational queries against it.

Impact: any *new* top-level hotspot field must also be added to
`frontend/src/api/responseValidation.js`'s `validateHotspot()` whitelist or
it is silently dropped before reaching the public/preview viewer — this was
missed once for `layerId`/`visibilityRule` and caused both features to be
inert for real visitors despite full editor and backend test coverage
passing (`docs/03_CURRENT_STATE.md` § Current Risks).

## 2026-07-11 - Rich Hotspot Text Is Safe By Construction, Not Sanitized

`action.richBody` supports a closed set of Markdown-like inline markers
(`**bold**`, `*italic*`, `[text](url)`, `"- "` lists). The renderer
(`frontend/src/canvas/richBody.js` + `RichBodyText.jsx`) never parses the
input as HTML at all — unrecognized syntax, including a literal
`<script>` tag, falls through unchanged as an inert text token rendered via
plain React elements. `dangerouslySetInnerHTML` is never called anywhere in
this path.

Reason: a sanitizer (allowlist-parse-then-strip) is a second place to have a
bug in; not parsing the input as HTML in the first place removes the entire
vulnerability class instead of trying to close it after the fact.

Impact: the feature set is intentionally small (no nested markup, no raw
HTML passthrough, no tables/headings). Extending it means extending the
inline-marker grammar, not adding an HTML allowlist.

## 2026-07-11 - Hotspot Reposition Is Move-Mode, Not Click-And-Drag

Repositioning an existing hotspot is a toggle ("Move," then click the new
spot on the model), not click-and-drag on the marker itself.

Reason: the marker is a drei `<Html>` DOM overlay, not a 3D object, which
makes a real click-drag gesture (DOM pointer capture racing a 3D raycast
against the model underneath) fragile to get right. Move-mode reuses the
exact same click-to-place path as initial placement (including the
front-facing-surface rule), so it needed no new interaction code and — since
it is click-driven rather than a continuous drag gesture — was directly
browser-verifiable rather than requiring trust in unverified pointer-drag
logic.

Impact: repositioning takes two clicks instead of one drag. Revisit only if
user feedback specifically asks for drag.

## 2026-07-11 - Hotspot Layers Have No Registry

`layerId` is a freeform string on each hotspot with no separate
`HotspotLayer` table or config array. A layer exists exactly as long as some
hotspot references its id; the editor's "Layer" field offers a `<datalist>`
of already-used names for reuse, and the viewer derives the distinct set
live from whatever hotspots are actually present.

Reason: consistent with the "no schema change" decision above — a registry
would be a second source of truth to keep in sync with the hotspots array
for a feature whose expected cardinality (a handful of layers per product)
does not need one.

Impact: there is no rename-all-at-once or delete-if-unused operation; renaming
a layer means re-typing it on every hotspot that used the old name. Revisit
only if layer counts or rename frequency make that friction real.

## 2026-07-11 - Hotspot Click Analytics Is A Count-Only Aggregate, Not An Event Log

`HotspotClickCount` stores one row per `(productId, hotspotId)` with an
incrementing counter — no IP address, user agent, referrer, or per-click
timestamp. `POST /api/products/:id/hotspots/:hotspotId/click` is public and
unauthenticated (real visitors, not admins, generate clicks) and always
responds `204`, even for an unknown or unpublished product id, so it can
never be used to enumerate which products exist or their publish state.

Reason: the only stated requirement was "counts only; no PII" — an event log
would need a retention/deletion policy and a much larger privacy surface for
data nothing in the product asked for.

Impact: no per-click timeline, no funnel/dwell-time analysis, no way to
de-duplicate rapid repeat clicks from one visitor. If richer analytics are
ever wanted, that is a new decision, not an extension of this table.

## 2026-07-12 - Product Guided Tour Is Replaced By Ordered Hotspot Navigation

New product authoring uses `hotspots[]` plus optional `hotspotNavigation`
instead of writing a second `tour.steps[]` sequence. `displayOrder` is the one
visitor navigation order; the viewer synchronizes numbered markers, camera
focus, content, and Previous/Next controls. Existing legacy tours remain
dual-readable and read-only during the migration window.

Migration decisions: only direct marker clicks increment engagement; camera-
only steps remain legacy until an operator places a real hotspot; zero legacy
usage must be observed for 30 days before removal; kiosk auto-play is outside
the standard product flow and may receive only a time-limited exemption when
real usage is demonstrated.

Reason: maintaining hotspot and tour-step authoring separately duplicated
ordering, camera, content, validation, and references while the automatic
playback fields were not implemented by the viewer. Ordered annotations cover
the actual showroom use case with less state and safer authoring.

Impact: legacy data is not deleted or rewritten by ordinary editor saves. A
read-only audit/migration path and runtime kill switch remain until the removal
entry criteria are satisfied. The obsolete Product Editor Tour tab and its
keyboard shortcut are removed; legacy data remains available to migration
tooling and compatible viewer fallbacks. Showroom V2 Guided Waypoints are unrelated and
unchanged.

## Pending Decisions

| Decision | Needed from |
| --- | --- |
| Production SSO/identity provider (role model itself is implemented — see `docs/08_ACCOUNT_SYSTEM_SPEC.md`) | Product/operations |
| Production domains for frontend, API, and assets | Operations |
| R2 CORS, lifecycle, token scope, custom domain | Operations |
| PostgreSQL backup retention and restore owner | Operations |
| Source asset backup/version retention | Operations/product |
| Expected traffic and SLOs | Product/operations |
| Whether existing showrooms without explicit Infinite Studio radii should use new fallback values | Product |
| Whether imported-file recovery must work cross-device | Product |
| Whether public viewer needs configurable look sensitivity | Product |
| Whether Guided Waypoints' `introMode: "play_intro"` should actually be implemented (data model field exists, never wired in `WaypointNavigation`) | Product |
