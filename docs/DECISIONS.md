# Decisions

## Preview Worker V2

Preview execution is owned by PostgreSQL `pg-boss` on the VPS; `AssetPreviewJob`
remains the API/audit state record. V3 uses content-addressed WebP keys under
`public/previews/v3/`, renderer version and a versioned render-profile
fingerprint in cache identity, AUTO/MANUAL mode, generation fencing and an
active attempt token. The default profile deterministically frames object
bounds and chooses a contrast-aware studio backdrop from material luminance;
admin callers may select only allowlisted 3/4 camera and studio-background
presets. GLB/glTF/HDR rendering reads private storage only; glTF dependencies
must be local safe descendants of the source directory. The Shopify
`screenshot-glb` 4.1.0 file-server pattern is vendored under `backend/vendor/`
with MIT notice, adapted to deny traversal and remote URLs. A heartbeat row is
the liveness contract for the asset and Showroom consumers; container health
checks fail when the enabled worker is missing or stale. The 2026-08-28
production canary verified the enabled V2/V3 asset worker; the rollout evidence
and remaining soak target are recorded in `OPERATIONS.md`.

## Generated visual provenance and Showroom cover captures

Image selection is resolved at read time, never by writing a generated public
URL into Product, Environment or Showroom records. The additive `visual`
contract reports the selected URL, origin and job state; existing
`thumbnailUrl` remains a compatibility alias. Manual thumbnails, then gallery
images, take precedence over generated outputs.

`ShowroomPreviewJob` snapshots the visual scene and READY source dependencies
at publish time, hashes both with the renderer version, and fences every claim,
heartbeat and completion on generation plus attempt token. Output keys are
immutable, and the output IMAGE FK is restrictive so a referenced capture
cannot be deleted. The renderer sees only materialized private MODEL/HDR bytes through
localhost servers. `SHOWROOM_PREVIEW_ENABLED` is false by default and the
Compose service is an opt-in profile, so a schema/code deploy cannot enable it
or replace editorial media.

Cover rendering is deliberately not a second visitor renderer: it keeps the
first two visible placements ordered by `displayOrder` and disables shadow maps
in headless Chromium. This bounded, deterministic card budget prevents a dense
published scene from starving the single queue consumer. Card framing uses the
selected geometry bounds, not the saved visitor camera; the interactive
Showroom keeps its own full scene and lighting behavior.
The renderer version is part of the immutable output identity and is bumped
when card composition changes, so an older generated image is never silently
reused after a renderer fix.

## Bounded JSON snapshots for dense Showroom drafts

Admin JSON requests are capped at 1 MiB. Showroom saves use a full,
versioned configuration snapshot, and the framework default of 100 KB rejects
a valid 500-placement operational scene before schema/reference validation can
run. The 1 MiB limit supports the documented heavy-scene envelope while
keeping JSON APIs bounded; binary uploads remain on the dedicated upload flow.

Only active decisions are retained here. Superseded rationale remains in Git
history.

## Platform and data

- PostgreSQL/Prisma is the system of record. Migrations are additive-first and
  deployed before dependent code.
- Production is a single Ubuntu VPS deployment managed by Docker Compose. Host
  Nginx is the only public ingress; API/frontend bind loopback, PostgreSQL has
  no host port, and Cloudflare continues to proxy DNS and public R2 assets.
  Releases use immutable commit/time/content-hash tags and an atomic `current`
  symlink. Application rollback never deletes a volume or down-migrates data.
- The VPS clock must have a working external reference. Where outbound NTP
  receives no response, use the Ubuntu `htpdate` package with certificate
  verification and independent HTTPS sources from the versioned configuration;
  keep only one clock writer active. Confirm actual offset, not an NTP-only
  status flag. Backup upload must succeed before local backup pruning; executable
  script permissions and the uptime runner's restart drop-in are part of the
  deployment contract.
- The application topology is local, an isolated VPS staging Compose project,
  and production. Staging has a separate PostgreSQL volume, credentials, local
  storage volumes, loopback port, network and resource limits; it never shares
  a production database, volume, session secret or R2 credential. It uses a
  staging-only least-privilege R2 credential; private avatar direct-upload and
  signed-read behavior passed there. Viewer rollout variables are Vite build-
  time, artifact-global switches, not a percentage or per-operator canary
  mechanism.
- Draft snapshot is canonical working state; published snapshot is canonical
  public state. Relational fields are projections for query/index/join use.
- Existing showrooms retain the `legacy-v1` lighting pipeline until an operator
  explicitly applies `studio-v2` in the editor and publishes normally. Modern
  preview is local state and does not dirty the draft. `sun.syncExterior` is
  opt-in: only new or explicitly modernized snapshots link directional-light
  shadows to the visible exterior sun, preserving established published visuals.
  Rollback keeps newer showroom snapshots intact; it never down-migrates
  lighting or exterior data.
- Snapshot changes use optimistic revision where implemented. Every
  ProductDraft/ProductPublishedConfig/ShowroomDraft/ShowroomPublishedConfig
  write is stamped with an explicit `schemaVersion` (2026-07-26, X1/DATA-002:
  `backend/src/lib/configSnapshotVersioning.js`); a real future shape change
  registers an upgrade step there instead of an ad-hoc dual-read migration.
  Old rows are converged via a one-time, bounded-batch, dry-run-capable
  backfill (`npm run config-snapshot:backfill`) that selects every snapshot
  below its target version, not only unversioned rows. Showroom responses
  normalize snapshots to the current reader schema, while
  `SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION` can pin storage writes to v2-v4 during
  reader-first rollout; this avoids requiring a permanent dual-read branch
  after convergence.
- Product lighting remains a separate snapshot contract: `presentation` is
  `studio` or `daylight`, with ambient/key/fill intensity, shadow enablement
  and constrained Daylight sun angles. Missing/legacy Product lighting resolves
  to Studio so a read or deploy cannot alter an existing presentation.
- Product snapshot v6 adds collision-aware Experience camera safety. Its
  `cameraSafety` setting is configuration only: `auto` samples the current GLB
  at runtime, `free` keeps unrestricted azimuth, and `custom` stores degree
  bounds around the default view. No raycast result or room URL is persisted.
  Admin preview and public viewer share an opaque-mesh, two-sided guard so
  walls remain visually opaque while room meshes never capture product or
  hotspot pointer events.
- Product snapshot v7 adds `productTransform.groundingMode`. New Experience
  room selections use `auto`: the editor and public viewer raycast opaque room
  meshes at a bounded product footprint and align the product's measured lower
  bound to the highest support hit. `position.y` then remains an explicit
  authored lift. Legacy snapshots normalize to `manual`, preserving existing
  visual placement. The grounding query runs only after model, room or
  transform changes and reuses the private collision raycast, so it cannot
  capture product/hotspot pointer events or persist runtime raycast results.
- Product snapshot v9 keeps visible backdrop presentation separate from HDR
  environment identity. `backgroundConfig.mode = solid` accepts only a HEX
  color; renderer paths use it for the backdrop and hide floor/grid while HDR
  remains lighting-only. Experience rooms intentionally ignore the visible
  solid backdrop and retain the setting for a later Orbit/Showcase view.
  Missing configuration remains `legacy`.
- Product snapshot v5 replaces the procedural room-skin registry with the
  asset-backed `experience` mode. The snapshot has exactly one
  `experienceConfig.roomAssetId` and a manually authored product transform;
  room URLs and embedded Asset records are response-only. Only READY MODEL
  assets tagged `PRODUCT_EXPERIENCE_ROOM` may be selected. Product authors
  can tag existing models or upload a GLB from the picker; normal Asset
  reference/access/delete guards apply. Public and Admin serializers resolve
  the current room URL without persisting it. Publish blocks an unusable room;
  public rendering falls back to Orbit for an unavailable room and the client
  retries failed/timed-out room loads without losing the product viewer.
  Reader-first normalization drops all legacy `roomSkinId` fields and
  restores Orbit. `ProductRoomSkinSelectionCount` is intentionally retained
  for historical retention and is no longer read or written; its physical
  removal requires a separate approved migration. The existing bounded
  `config-snapshot:backfill` command is the documented convergence procedure
  for untouched ProductDraft and ProductPublishedConfig rows.
- Legacy `Product.modelUrl` and `Environment.hdrUrl` remain during asset rollout;
  writes preserve compatible mirrors until a separately approved migration.

## Assets and delivery

- Asset identity is a validated relative key, never a public URL.
- Showroom draft/published snapshots persist placement `assetId` and catalog
  environment identity only. Admin editor responses resolve the current asset/HDR
  URL transiently; write normalization removes resolved `modelUrl`, embedded
  asset payloads, thumbnail URLs, and HDR public URLs before persistence.
- Automatic MODEL variants preserve the original as HIGH and create
  content-addressed BALANCED/CONSTRAINED outputs. Source identity is the full
  authoritative SHA-256, never ETag. `AssetDerivativeJob` owns lease,
  heartbeat, retry and selected-output state; every attempt artifact points to
  its job. Conditional publication and private/public checksum read-back must
  succeed before selection. Orphan tooling is inventory-only and cannot
  authorize or perform R2 deletion.
- Recipe V1 must preserve renderer-facing glTF semantics over marginal byte
  savings: named material/mesh identities and material-variant mappings are
  not deduplicated; `prune` is skipped when a non-default
  `KHR_texture_transform` UV set is present because generic reachability cannot
  prove that accessor remains live.
- `user-content/avatars/` and `user-content/avatar-uploads/` are reserved
  profile-media namespaces. Asset create/update/upload validation rejects them,
  and legacy raw Asset cleanup excludes any row or stored upload locator in
  those namespaces as defense in depth.
- Storage provider is selectable local or R2. Direct R2 uploads bypass backend
  file transfer but completion revalidates the stored object.
- A new upload is represented by an `AssetUploadSession`, scoped by owner/tenant
  and a unique idempotency key. No Asset row exists until staged bytes validate
  and promotion succeeds; a replay with different payload data is a conflict.
  Existing provisional-Asset upload records remain readable for triage, but
  their create/complete/cancel write endpoints and Admin retry UI are disabled
  outside tests; only `AssetUploadSession` is an active Admin upload path.
- Validation/completion owns a unique claim token. A stale validator must prove
  it still owns that token immediately before promotion and again in the Asset
  linking transaction, so it cannot overwrite a newer completed attempt.
- Cancel and staged validation failure are DB state transitions only; neither
  performs an unconditional staging delete while a PUT capability may remain
  valid. After capability drain the sweeper reconciles staging for terminal
  failed/cancelled/expired sessions and for completed sessions whose final Asset
  is already linked. Completed-session cleanup is staging-only.
- Each presigned upload attempt reserves a monotonic capability generation and
  conservative expiry before its URL can be returned. Expiry cleanup uses
  `max(session expiry, capability expiry) + grace`, terminal-state/hold/recovery
  gates, exact HEAD identity, CAS state writes, and a delayed absence rescan.
  Unconditional application storage delete is forbidden. Cloudflare's current
  R2 contracts expose no atomic conditional DeleteObject, so the sweeper may
  expire/reconcile sessions but reports explicit object deletion as blocked.
  Age-only lifecycle is also forbidden because it cannot honor DB hold/recovery
  state. R2 deletion requires a real presign freeze held through capability
  drain and maintenance execution, or a future atomic provider primitive.
- “Validate all” is a persistent, bounded snapshot run rather than a single
  oldest-50 query. Completed run bookkeeping has an explicit 30-day retention.
- Validation writes are generation-fenced and persistent run results are
  claim-token-fenced. Upload promotion uses full-UUID final keys plus atomic
  provider no-clobber (`link` locally, conditional R2 `PutObject`). R2 GET is
  fenced to the ETag inspected during validation, the promoted final is
  re-inspected before the Asset transaction, and staging remains until the
  capability drain/lifecycle path. Legacy Admin asset hard-delete remains disabled
  until one manifest-driven, journaled, quarantined executor has passed staging
  apply/rollback rehearsal.
- Public R2 access is allowlist-based and read-only; no bucket listing.
- Storage validation and public availability are separate facts. Public-origin
  checks use HEAD, with a bounded Range GET fallback, and publishing may enforce
  a fresh successful public check through an explicit environment flag.
- New uploads use flat `models/`, `environments/`, and `images/` prefixes.
- Avatar normalization never writes back to a client-writable presigned key.
  The server writes normalized bytes directly to its random final key with
  provider no-clobber, then reads them back byte-for-byte before activation.
  A lost successful response is reconciled by that readback. The provider's
  actual capability expiry is persisted after signing. Completion owns a unique
  processing token, activation is fenced by that token, and the stale watchdog
  must win its CAS before it can enqueue cleanup. Completed staging and
  abandoned `PROCESSING` rows are queued only after the later of upload or
  capability expiry plus five minutes of grace. Final cleanup also requires a
  persisted SHA-256 match and a fresh no-live-profile-reference check.
  R2 still has no atomic conditional delete, so profile-media cleanup is queued
  but its adapter refuses `DeleteObject`; execution waits for the same real
  presign-freeze maintenance path as other R2 staging cleanup. Local storage may
  delete because it has no external presigned writer.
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
  Defaults describe code behavior only. Current runtime exposure belongs in
  `PROJECT.md` and must be verified through capabilities and provider state;
  a true capability is not authenticated-flow or cleanup evidence. Production
  exposure that precedes required evidence must be reconciled explicitly,
  without silently treating it as accepted rollout or changing flags during a
  read-only assessment.
- Customer identity and community V1 is approved. The Google identity flow is
  implemented behind a default-false capability; Community API and
  Customer/Admin surfaces are also implemented, while end-to-end operational
  acceptance remains separate. It adds
  Google OIDC alongside the existing email/password Customer path, favorites
  and history. Google uses the server-side authorization-code flow with state,
  nonce and PKCE; the backend verifies the returned ID token and creates the
  existing opaque Showroom session. Only the provider's immutable `sub` is an
  identity key. No Google access/refresh token is retained because Showroom
  does not call Google APIs. The OAuth transaction stores only a hashed state,
  is browser-bound, single-use and short-lived; its signed httpOnly cookie
  protects the PKCE verifier/nonce and is cleared on every terminal callback.
  LINK/CLOSE transactions additionally persist the initiating opaque session
  ID and reject callback completion from any replacement session of the same
  Customer. A per-IP start limiter and expiry/used-row cleanup keep the public
  initiation surface bounded.
  Callback handling allowlists the return path and exact redirect URI, and
  validates discovery issuer, signature/JWKS, `iss`, `aud`/`azp`, `exp`/`iat`,
  nonce and `email_verified`; tokens, authorization codes, state and verifier
  must never enter logs, audit or Sentry.

  A new Google `sub` is never auto-linked solely by matching email to an
  existing password account: if that email belongs to any existing Customer,
  callback ends without creating/linking a session and directs the Customer to
  a separately authenticated link flow. Linking requires a current Customer
  session, fresh password and audit; its callback independently rechecks the
  exact server session. A changed
  Google email never silently mutates `User.email`; an established identity is
  still accepted only after the full token validation above. A Google-only
  Customer has `passwordHash = null`; every login/reset/change/close consumer
  must branch safely rather than passing null to bcrypt; the database also
  requires a password hash for every STAFF row. Google-only closure
  requires a fresh Google reauthentication: the short-lived transaction asks
  for the essential `auth_time` claim and rejects one predating its start (with
  a small clock-skew allowance), then verifies the returned subject is linked
  to the same Customer. STAFF always retains a local
  password. Google identity creation requires a server-verified
  `email_verified` claim.
- `CUSTOMER_GOOGLE_AUTH_ENABLED` and `CUSTOMER_COMMUNITY_ENABLED` are
  default-false, independently dependency-validated capabilities. Community
  rollout requires evidence of real email-verification delivery and
  authenticated moderation/report handling. Server authorization, verified-email
  and ownership checks apply independently of a frontend capability response.
- Community V1 consists of one Customer-owned Product review per Product
  (integer rating 1--5 plus plain-text body) and plain-text, top-level
  Showroom comments. Only email-verified Customers, including verified Google
  identities, may create them; only `PUBLISHED` Products and `PUBLISHED`
  Showrooms may be targeted. `UNLISTED`, draft and archived targets neither
  accept community writes nor expose existing community content. Reviews/
  comments are immediately public, while the public payload exposes only the
  content ID, author's display name and timestamps--never email, Customer ID
  or private avatar URL. A Product rating is a community rating, not a
  verified-purchase claim, and derives only from `PUBLISHED` reviews.
- Customer content has `PUBLISHED`, `HIDDEN`, `REMOVED` and
  `DELETED_BY_AUTHOR` states. Authors may edit/delete only their own content;
  `SYSTEM_ADMIN` is the sole V1 moderator and all status changes are audited
  with closed-vocabulary reason codes and explicit actions
  `community.review.*`/`community.comment.*`. Readers may file one
  reason-coded report per target; reports do not auto-hide content. Creation,
  update and reporting have per-user/IP rate limits; bodies are normalized,
  non-empty plain text with bounded Unicode length and never become unbounded
  audit/Sentry metadata. Rich HTML, media, replies, reactions and public
  avatars are deliberately out of scope.

  Account export includes the Customer's own content and status. Closure must
  atomically remove authored public bodies and review ratings from public
  projections, mark the rows `DELETED_BY_AUTHOR`, revoke sessions, and disable
  local login. Closure keeps reports, moderation records and audit for 365 days
  under the normal legal-hold policy. It retains a versioned server-HMAC tombstone of the
  Google `sub` for 90 days to prevent immediate re-enrolment, then deletes that
  tombstone so the person may create a new account. The raw provider subject is
  not retained after closure. The current and (only during rotation) prior
  HMAC keys are both checked, so a secret rotation cannot bypass the 90-day
  hold; the prior key remains configured until its tombstones expire. Closure
  performs all database mutations atomically, then queues avatar-object
  cleanup after commit. Tombstone and expired/used OAuth-transaction cleanup
  default to dry-run and only delete with an explicit execute/confirmation
  command. `AccountIdentity` has
  a restrictive user FK, so cascade behavior cannot choose this policy.
- The implemented schema is additive: `AccountIdentity`, a single-use expiring
  OAuth transaction, `ProductReview`, `ShowroomComment` and `ContentReport`. Review
  uniqueness is enforced by `(userId, productId)` and the PostgreSQL migration
  enforces the 1--5 range. `AccountIdentity` is unique on `(provider, subject)`;
  report target/reason are enums and duplicate-report behavior is unique per
  reporter/target. Content rows retain immutable creation timestamps,
  moderation actor/time/reason and indexes for their public target/status
  ordering. Public lists use bounded stable cursor pagination and filter to
  `PUBLISHED`; private and Admin lists retain the current `{ data, total,
  limit, offset }` convention. New public/API fields are additive only.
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
- Release notes are a system-owned publishing stream, not product/showroom
  draft data. Only `SYSTEM_ADMIN` can author their constrained structured rich
  documents, insert READY IMAGE Asset references, publish or archive. A
  published note is immutable; a correction is a new note so public and Admin
  history remains auditable. Asset URLs are response-only and a release-note
  reference blocks destructive Asset deletion.

## Frontend and UX

- Public UI is light editorial and localized in Vietnamese/English. Authored
  product/showroom content is never machine-translated.
- Admin is a dual-theme desktop operations workspace. Below 1024px it shows a
  desktop gate; the Showroom 3D editor additionally requires 1280×720.
- Admin lists use server-driven bounded pagination, allowlisted sort/filter, and
  URL state. Mobile-specific Admin CRUD is not currently supported.
- The four operational catalog APIs (Products, Showrooms, Environments and
  Assets) always return `{ data, total, limit, offset }`; UI list state has a
  shared URL contract, while resource-only filters remain explicit query keys.
- Product catalog opens a full interactive 3D quick-view modal before detail;
  its compact information and controls rail is on the left, while the right
  rail suggests other catalog models that replace the preview in place. It
  retains the standard product viewer's variants, hotspots, guided navigation
  and recovery behavior. Showroom catalog remains compact and links detail
  separately from 3D entry.
- Showroom space types are explicit: Infinite Studio, Bounded Room, Template.
- Window exteriors are bundled procedural scene resources, not remote image
  assets: an operator selects city/garden/coast, time of day, orientation,
  horizon height and motion in the Showroom inspector. They are rendered only
  as visual scenery through room-shell openings. HDR remains available for IBL
  but its visible backdrop is suppressed while the exterior is enabled, so two
  incompatible backgrounds never overlap.
- The exterior sun is an interpretation of the key directional light only when
  `lightingConfig.sun.syncExterior === true`. Three's `Sky` consumes the sun
  direction as a world-space uniform, so exterior rotation never transforms
  that vector; the renderer passes the key-light world direction unchanged.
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
- Showroom asset quality and renderer quality are separate decisions. Asset URLs
  are snapshotted before scene mount and never auto hot-swap. Adaptive/manual
  derivative selection is default-off and requires complete recipe coverage.
  With coverage, `qualityManifest.contentRecommendation` is a ceiling and the
  selected URL tier is the stricter of content and device capability; renderer
  adaptation can only downgrade during a session. A manual selection change
  uses a full document reload to release loader/cache/GPU ownership.
- Public Viewer streaming is independently default-off behind
  `VITE_SHOWROOM_STREAMING_ENABLED`. Its scheduler de-duplicates URLs and
  admits spawn-region critical assets before bounded-concurrency background
  assets. Unloaded placements preserve interaction with a lightweight proxy.
  GLTF cache eviction is intentionally deferred until cache-lease ownership is
  defined across Viewer and Product Modal consumers; avoiding a reload hitch or
  disposal of a live asset outweighs speculative VRAM reclamation.
- Viewer hover never repartitions an instanced group. It changes only the
  relevant instance/proxy visual state; bounds are recomputed only after a real
  matrix update. Center reticle raycasts query an interactive placement spatial
  index at at most 15 Hz after camera motion rather than traversing all models
  every frame. Post-processing is part of readiness only after its composer has
  completed a warm-up render; a bounded failure disables effects and keeps the
  showroom usable.
- Hotspot schema v2 lives in snapshot JSON. Rich body uses a closed marker parser,
  not HTML parsing. Layers are freeform strings, not a registry. Analytics is a
  count-only aggregate without IP/user-agent/per-click event rows.
- Ordered hotspot navigation replaces new Guided Tour authoring. Legacy TourStep
  remains dual-readable until an observed, reversible migration proves removal
  safe.
