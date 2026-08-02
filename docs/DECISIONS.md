# Decisions

Only active decisions are retained here. Superseded rationale remains in Git
history.

## Platform and data

- PostgreSQL/Prisma is the system of record. Migrations are additive-first and
  deployed before dependent code.
- Draft snapshot is canonical working state; published snapshot is canonical
  public state. Relational fields are projections for query/index/join use.
- Existing showrooms retain the `legacy-v1` lighting pipeline until an operator
  explicitly applies `studio-v2` in the editor and publishes normally. Modern
  preview is local state and does not dirty the draft. Rollback keeps schema-v3
  snapshots intact; it never down-migrates lighting data.
- Snapshot changes use optimistic revision where implemented. Every
  ProductDraft/ProductPublishedConfig/ShowroomDraft/ShowroomPublishedConfig
  write is stamped with an explicit `schemaVersion` (2026-07-26, X1/DATA-002:
  `backend/src/lib/configSnapshotVersioning.js`); a real future shape change
  registers an upgrade step there instead of an ad-hoc dual-read migration.
  Old rows are converged via a one-time, bounded-batch, dry-run-capable
  backfill (`npm run config-snapshot:backfill`) that selects every snapshot
  below its target version, not only unversioned rows. Showroom responses
  normalize snapshots to the current reader schema, while
  `SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION` can pin storage writes to v2 during
  the reader-first v3 rollout; this avoids requiring a permanent dual-read
  branch after convergence.
- Legacy `Product.modelUrl` and `Environment.hdrUrl` remain during asset rollout;
  writes preserve compatible mirrors until a separately approved migration.

## Assets and delivery

- Asset identity is a validated relative key, never a public URL.
- Storage provider is selectable local or R2. Direct R2 uploads bypass backend
  file transfer but completion revalidates the stored object.
- Public R2 access is allowlist-based and read-only; no bucket listing.
- Storage validation and public availability are separate facts. Public-origin
  checks use HEAD, with a bounded Range GET fallback, and publishing may enforce
  a fresh successful public check through an explicit environment flag.
- New uploads use flat `models/`, `environments/`, and `images/` prefixes.
- MODEL/HDR readiness and all referenced resources are validated at publish.
- Product environment selection uses the Environment catalog as its sole source
  of truth. Public HDR URLs are resolved at response time and Product renderers
  never fetch Drei preset assets from third-party origins.
- Hotspot media currently offers IMAGE only; video waits for a validated
  `VIDEO` kind.

## Identity and tenancy

- Runtime Admin auth is username/password to an httpOnly server session with
  CSRF, not localStorage JWT/API keys. API-key compatibility is test-only.
- Admin boot always probes `/api/admin/auth/me`; localStorage is not an auth
  signal. Before submitting credentials, the SPA obtains a short-lived
  double-submit token from `/api/admin/auth/csrf`. Invalid or revoked session
  cookies are cleared with their CSRF cookie on the definitive `401`.
- STAFF and CUSTOMER identities share session primitives but remain strict
  account-type boundaries. CUSTOMER never receives Admin permissions.
- CUSTOMER capabilities are default-off, dependency-validated feature flags.
- Organization resources are tenant-scoped. Shared/system resources remain
  shared; duplication into an org receives destination ownership and revalidates
  copied references.
- Disabling an organization removes its effective permissions immediately and
  revokes sessions whose only access came from that organization.
- Multi-organization membership is schema-compatible but application logic
  intentionally enforces one organization today.

## Publishing

- Products and Showrooms validate and publish transactionally from their draft.
- Organization `REQUIRE_APPROVAL` routes editors through PublishReview;
  authorized admins retain direct/override paths. Shared/system and `DIRECT`
  content keep direct publishing.
- Approval is bound to a draft hash/revision and becomes stale when the draft
  changes. Review publication and review status update share one transaction.
- Showroom lifecycle changes use an allowlisted status endpoint; a status change
  cannot bypass publish validation.

## Frontend and UX

- Public UI is light editorial and localized in Vietnamese/English. Authored
  product/showroom content is never machine-translated.
- Admin is a dual-theme desktop operations workspace. Below 1024px it shows a
  desktop gate; the Showroom 3D editor additionally requires 1280×720.
- Admin lists use server-driven bounded pagination, allowlisted sort/filter, and
  URL state. Mobile-specific Admin CRUD is not currently supported.
- Product catalog opens quick 3D preview before detail. Showroom catalog remains
  compact and links detail separately from 3D entry.
- Showroom space types are explicit: Infinite Studio, Bounded Room, Template.
- Local Product imports live in IndexedDB and use a promotion saga; snapshots may
  never persist local-only IDs.

## Three.js and content behavior

- Showroom editor/viewer use React Three Fiber, not a fork of Three.js Editor.
- Product editor/viewer have one imperative camera owner. Programmatic motion and
  user interaction share a spherical-orbit state machine; Zustand does not receive
  per-frame camera writes. Showroom migration to this runtime is deferred.
- Product scene preparation has one lifecycle owner
  (`frontend/src/scene-preparation/`) shared by Product Editor and every
  Product Viewer mode, mounted above Canvas/Suspense — not inside it — so a
  hung Model or HDR request cannot suspend the controller itself and always
  reaches a bounded terminal state (`ready`/`degraded`/`failed`) within its
  own resource-specific timeout budget. `generationId` tracks asset identity
  only; each resource's own `attemptId` increments on retry so late/stale
  callbacks and rapid model/HDR switching can never resurrect a superseded
  attempt or apply to the wrong generation. Model failure is fatal, with
  in-place retry (no page reload); HDR or renderer-compile failure degrades
  to Default Studio and never blocks interaction. Retrying after a resource
  timed out (as opposed to a thrown load error) must also clear that
  resource's loader cache (`useGLTF.clear`/`useEnvironment.clear`) before
  the new attempt, or the retry reuses the same never-settling promise —
  the error boundary's own cache-clear only fires on a thrown error, not a
  hang, which a real timed-out-retry E2E test caught.
- Product quality is derived from validated model complexity and coarse capability
  buckets. Runtime adaptation is monotonic downward within a session; filenames
  and manual operator bypasses are not quality inputs.
- Demand rendering reports performance only during active contiguous render
  windows; idle FPS is unavailable, not zero.
- Hotspot schema v2 lives in snapshot JSON. Rich body uses a closed marker parser,
  not HTML parsing. Layers are freeform strings, not a registry. Analytics is a
  count-only aggregate without IP/user-agent/per-click event rows.
- Ordered hotspot navigation replaces new Guided Tour authoring. Legacy TourStep
  remains dual-readable until an observed, reversible migration proves removal
  safe.
