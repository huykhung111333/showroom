# Current Implementation Plan: Customer Account Experience

Status: proposed. This is the active execution plan; the older asset-cleanup plan below is retained as historical reference.

## Objective

Complete the full Customer account experience on the public showroom: discoverable sign-in, registration/recovery, profile, security, avatar, favorites, recent history, Google sign-in, reviews/comments and Community activity. Production has no Customers, so the implementation does not need account-data migration, legacy UI compatibility, phased per-user exposure or backwards-navigation preservation for existing users. New intent state still needs a small, secure contract.

## Product decisions

- Public browsing, catalog and 3D viewing remain anonymous and unrestricted.
- Full-page auth remains the canonical flow for login, registration, recovery, Google callback, security, privacy and closure.
- A compact login modal is used only to preserve context for Favorite, review and comment intents; it never stores credentials or draft content in URLs/database.
- `returnTo` is always an internal allowlisted path and becomes the single path-restoration mechanism for password and Google auth. Only canonical public/account paths and an explicit bounded query allowlist are retained; `preview` and token-like query values are stripped before OAuth persistence.
- Every feature is implemented in this plan. A production feature flag is enabled only after its listed external dependency passes; that is release validation, not feature removal.


## Capability matrix and release gate

| Capability | Initial production state | Dependency before enable | Rollback |
|---|---|---|---|
| Password login | enabled for approved accounts | session/CSRF smoke | disable entry or image rollback for code failure |
| Registration/recovery | false until sender proof | verified domain, sender, real verification/reset delivery | set registration flag false |
| Profile/library/history | enable only after account core smoke | owner-only/session/privacy tests | set the affected flag false |
| Avatar | false initially | private-storage freeze executor, queue monitoring and staging cleanup/rollback proof | set avatar flag false; never delete objects ad hoc |
| Google | false until callback evidence | exact credential/redirect, callback, PKCE/replay and cookie-isolation proof | set Google flag false |
| Community | false until moderation evidence | email verification, moderation/report owner and rehearsal | set Community flag false |

The live VPS environment and capability API are authoritative. Repository examples, historical Render configuration and documentation are not proof of the active provider state.

## Task 1: Align effective capabilities and account prerequisites

**Description:** Verify the production configuration, make its effective capability response deliberate, and establish the dependencies for every enabled account capability.

**Acceptance criteria:**
- The capability API matches the intended state for registration, Google, Community, profile/avatar, library and history.
- Registration/recovery use a verified sender and production callback URL; Google has exact production credentials/redirect URI; Community has moderation ownership.
- Canonical docs describe the actual state and release prerequisites.

**Verification:** read-only runtime configuration/capability check; focused backend configuration tests; approved controlled external checks for email and Google.

**Likely files:** production environment/runbook and the four canonical docs when state changes.

## Task 2: Public account navigation and signed-in menu

**Description:** Add an Account entry to the desktop header, mobile navigation and footer. Do not couple account discovery to the release-notes dialog. Render `Đăng nhập` for guests; render a labeled account menu for Customers with profile, security, favorites, recent history, community, privacy and logout where enabled.

**Acceptance criteria:**
- Every public route with public chrome exposes an accessible route to `/account/login`; full-screen viewers retain their existing Back link and are not given competing chrome.
- The signed-in menu reflects capabilities without exposing disabled pages.
- Desktop and 390px mobile layouts have keyboard focus, Escape and 44px touch targets.

**Verification:** public-header/component tests, a11y checks, lint/build and desktop/mobile browser test.

**Dependencies:** Task 1.

**Likely files:** `frontend/src/public/PublicWebsite.jsx`, public styles/i18n, account-nav tests.

## Task 3: Unified safe return path

**Description:** Add one relative-path allowlist used by password login, registration/recovery completion, Google authorization and protected account routes. Remove the unconditional post-password-login redirect to `/account`.

**Acceptance criteria:**
- Product/showroom/account route → auth → completion returns to the original valid route. Full-screen viewer return behavior is explicitly limited to its existing Back link unless a viewer account action is added.
- External, protocol-relative, malformed and `/admin` values fall back safely to `/account`.
- Google and password login use equivalent return-path rules.

**Verification:** route/parser unit tests; login/component tests; E2E return-path cases.

**Dependencies:** Task 2.

**Likely files:** `AppRoot.jsx`, `AccountApp.jsx`, account route/API helpers and tests.

## Task 4: Full auth and account pages

**Description:** Audit the existing password login, registration, verification, resend, recovery/reset, profile, avatar, security, privacy/export/closure, favorites and history pages; implement only identified gaps. Convert protected account-route dead ends into clear sign-in CTAs with `returnTo`.

**Acceptance criteria:**
- Each enabled route is reachable from the account menu and has a complete success/error/empty state.
- Anonymous protected routes offer sign-in, never account data.
- Session expiration returns to login and preserves the allowed destination.

**Verification:** focused account unit/component tests; E2E registration → verify → login, recovery/reset, profile/avatar, export/closure and session-expiry flows.

**Dependencies:** Task 3.

**Likely files:** `frontend/src/account/*`, i18n and account tests.

## Task 5: Contextual authentication and personal library

**Description:** Keep the public page in place for account-dependent content actions. Guest Favorite, review and comment CTAs open an accessible login modal; successful login closes it and continues only a target-bound, short-lived intent. Favorite may continue once idempotently; review/comment restore an in-memory or sessionStorage draft and require an explicit second submit. Registration, Google and recovery leave the modal for their full pages with `returnTo`.

**Acceptance criteria:**
- Favorite is visible for guests but performs no anonymous read/write until user intent.
- Product review and Showroom comment preserve form text across login where safe, then submit only after explicit confirmation.
- Dialog has focus trap, Escape, restore-focus, accessible errors and no duplicate mutation under React StrictMode. Intent has TTL, target binding and cleanup on cancel/success; it never enters a URL, OAuth transaction or database.

**Verification:** component/dialog tests; authenticated/anonymous E2E favorite, review and comment tests; CSRF/rate-limit regression tests.

**Dependencies:** Tasks 3–4.

**Likely files:** `FavoriteAction.jsx`, `CommunityPanel.jsx`, shared account-prompt component, public detail pages and tests.

## Task 6: Google and Community controlled verification

**Description:** Activate and validate the already-designed Google and Community functionality rather than replacing it.

**Acceptance criteria:**
- Google: real authorization-code callback, state/nonce/PKCE replay rejection, Customer/STAFF cookie isolation, explicit identity linking and closure reauthentication. Use separate password-linked and Google-only controlled identities; one account cannot prove both link and Google-only closure.
- Community: verified Customer review/comment, edit/delete/report, SYSTEM_ADMIN moderation, public pagination/privacy and export/closure behavior.
- Email verification and reset delivery work through the approved sender domain.

**Verification:** backend integration tests and a controlled staging write run first. Production remains read-only unless the owner explicitly approves writes, exact records, retention/teardown and the resulting audit/tombstone policy; canonical documentation update follows verified state.

**Dependencies:** Tasks 1–5 and explicit production test-account authorization.

## Checkpoint A

Run focused regressions for Tasks 2–5, frontend lint/build, backend auth/community tests and a local end-to-end account pass. Review security, accessibility and capability state before release candidate creation. Run `npm run release:verify` once on the final unchanged candidate before any staging deploy.

## Task 7: Release and smoke

- Build one immutable staging candidate after the final unchanged-candidate release gate; run the approved staging account navigation and write flows there.
- Deploy the same verified candidate to production with unverified flags still false.
- Run one production read-only smoke for guest entry, login page, return-path presentation, console/network and desktop/mobile. Do not create demo/customer/review/history data.
- Enable a verified capability one flag at a time only after its controlled evidence is approved; smoke only the approved scope.
- Disable the failing flag first for a capability issue; roll back the application image only for a code/release failure. Never down-migrate the database.

## Explicitly removed because production has no users

- Data migration/backfill for existing Customer sessions, profiles, favorites, history or identities.
- Legacy navigation compatibility and old-route analytics migration.
- Per-user rollout cohorts, account communication campaigns and staged percentage exposure.
- Modal/action state compatibility with old frontend builds.
- Customer-data preservation testing for a prior production population.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Open redirect | Central allowlist and unit/E2E coverage. |
| Unverified external auth/email rollout | Use controlled test account and do not enable the flag until evidence passes. |
| Duplicate write after modal auth | One-shot intent token and explicit post-login confirmation for review/comment. |
| Modal accessibility regression | Dialog focus, Escape, restore-focus and mobile keyboard coverage. |
| Account UI exposes disabled capability | Capability-driven menu/routes plus server authorization as source of truth. |

---

# Implementation Plan: Controlled Asset Cleanup and Garbage Prevention

Last updated: 2026-08-12. Status: the release owner authorized production R2/DB
cleanup, duplicate and near-duplicate removal, Internet asset acquisition, R2
to-Product mapping, and representative data for every application screen. The
authorization does not waive the manifest, recovery, presign-drain, bounded
batch, or post-apply verification gates below.

## Objective

Produce a clean production database and R2 library, remove exact duplicates,
near-duplicate assets and unreferenced garbage, map every retained content asset
to authoritative Asset/Product/Environment/Showroom data, and populate all
public, Admin, and enabled Account screens with coherent representative data.
Then keep the upload, validation, retention, and monitoring contracts from
allowing the same garbage to recur.

Safety is the primary requirement. Every production delete must be generated by
a reproducible read-only inventory, protected by the same complete live-reference
scan used by the API, approved by exact ID/key, executed in bounded batches, and
followed by reconciliation and public smoke tests.

## Current production baseline (2026-08-12)

- PostgreSQL is a fresh VPS database: 0 Assets, 0 Environments, 0 Showrooms,
  1 accidental draft Product named `ZZZZ`, 1 SYSTEM_ADMIN, and 2 audit events.
- R2 has 147 objects totaling 1,058,911,783 bytes across models, environments,
  images, and orphan public previews. `uploads/`, `quarantine/`, `avatars/`, and
  `user-content/` are empty.
- Full streamed SHA-256 found 75 unique contents and 54 exact-duplicate groups.
  Retaining one object per exact hash would reclaim 599,841,752 bytes.
- The 72 MODEL objects reduce to 30 unique byte contents. Geometry inspection
  found two additional near-duplicate groups: `demo-carpaint` versus
  `demo-wickerbasket`, and `room` versus `studio-2-v2`. The three `studio-2`
  generations require a visual/semantic keeper decision rather than a filename
  assumption.
- The live API reports database and R2 healthy. Daily database backup and restore
  verification are active, but R2 object rollback still needs an explicit
  quarantine/archive manifest before production deletion.
- All five customer/account feature flags are currently false. Enabling them is
  a separate ordered rollout after content and storage reconciliation.

The older 2026-08-04 inventory below is retained as historical evidence for the
cleanup tooling design; it is not the current VPS data state and cannot
authorize any 2026-08-12 action.

## Adversarial review reconciliation (2026-08-12)

Single-model adversarial review completed. Cross-model review was offered twice
and skipped because no explicit CLI/manual option was selected. All 22 findings
are valid and actionable; none were dismissed as noise.

1. Inventory every R2 writer/credential (API, workers, preview/derivative jobs,
   deploy/CI and dashboard access) and hold an enforceable mutation fence across
   the whole copy/readback/delete window. Application presign freeze alone is
   insufficient.
2. Run a fresh checksumed logical DB backup and selective graph restore drill in
   a disposable target *before* GO. Production restore is rollback-only and
   never a phase-six verification command.
3. Use a separate, non-public archive with a retention rule and no-clobber
   writes as the recovery authority; same-bucket quarantine is an additional
   convenience copy only, never the sole recovery or journal evidence.
4. Version, canonicalize and sign each manifest/approval envelope. Bind it to
   expiry, operation ID anti-replay, approver/executor identities, full object
   identity/metadata and external append-only readback.
5. Under the mutation fence, repeat complete listing and hash/object-identity
   verification; every streamed GET must match the listed generation or abort.
6. Keeper selection requires provenance/license/owner intent and an external
   link/cache policy, not only byte hash. Map and validate retainers before
   aliases are deleted.
7. MODEL near-duplicate review must compare node/bone names, animation/morph,
   cameras, material/texture/UV bindings, variants, orientation/units,
   extensions and placement semantics; unknown/unsupported data fails closed.
8. Archive and restore verify exact byte SHA-256 *and* content type, cache
   headers, content encoding and custom metadata, including a representative
   large MODEL/HDR restore rehearsal.
9. Verify Cloudflare purge capability and separately check origin/cache-busted
   reads from ordinary cache delivery; immutable/stale cache cannot be used to
   assert removed keys immediately return 404.
10. Seed imports use a reserved owner/namespace marker, compare-and-fail on
    foreign drift, expected row versions, per-slice journal/resume and no-op
    retries; they never silently overwrite operator content.
11. Existing-object registration is a privileged new boundary: strict safe-key
    allowlist, generation/hash/public fence, full validation, ownership and
    audit tests are mandatory. It is not a legacy upload shortcut.
12. Generate audit and review data through legitimate authenticated services and
    publish/review actions; never insert fabricated AuditEvent records directly.
13. Account flags roll out with capability-cache propagation and rollback checks.
    Avatar stays disabled until ongoing private-R2 write/read/recovery cleanup
    is proven, not merely because its prefix is empty today.
14. Production route/CRUD smoke uses a dedicated fixture namespace, role/tenant
    and negative-authorization matrix, email/rate-limit controls and per-flow
    cleanup/rollback; it includes CSRF, session isolation, stale revision and
    approval cases.
15. Internet assets require source allowlist, license/provenance/attribution,
    bounded HTTPS download, magic-byte/type/size/decompression checks and the
    normal validated ingestion path.
16. Manifests model typed object roles/actions/dependencies rather than one flat
    disposition; unknown keys and unparseable shapes block apply.
17. Canaries cover small images, large MODEL/HDR, cache classes and interruption
    points rather than only one small object.
18. Build and validate the keeper mapping before destructive mutation, then
    activate it transactionally as far as DB/R2 boundaries permit.
19. Baselines expire; any R2/DB drift requires a new complete manifest,
    reclassification and approval rather than reusing the 147-object count.
20. Completion uses a route/fixture coverage matrix for search/filter/pagination,
    statuses, ownership/review states, variants/media and large-showroom paths;
    count targets alone do not prove screens are populated.
21. Keep an explicit pre-change diff inventory and build/deploy only an isolated
    clean release commit; never stage, package or revert unrelated worktree
    changes.
22. Update the canonical Project, Operations, Decisions and Roadmap documents
    for any resulting storage, cleanup, import, cache, deployment or rollout
    contract change.

## Scope boundaries

- Planning, implementation, deployment, production database writes, R2 writes,
  bounded R2 deletion, and content seeding are authorized by the release owner.
  Every destructive batch still requires an exact generated manifest and a
  successful recovery/freeze gate immediately before apply.
- Preview jobs, public-origin availability, duplicate READY assets, incomplete
  uploads, and genuinely missing objects are separate categories. They must not
  be bulk-deleted under one generic definition of “garbage.”
- No production action may infer provider state from `render.yaml`, workflow
  files, or repository environment examples.

## Verified evidence

| Finding | Evidence | Confidence / limitation |
| --- | --- | --- |
| Production currently exposes 82 Asset rows. | Read-only traversal of all five pages of `/admin/assets` on 2026-08-04: pages 1–20, 21–40, 41–60, 61–80, 81–82. | High for that observation time; the dataset can change. |
| Status split is 65 READY, 7 PENDING, 10 MISSING. | Same Admin traversal, with every row projected from the rendered table. | High for that observation time. |
| Public availability is 40 verified, 24 expired, 11 unavailable, 7 unknown. | Same Admin traversal. Cross-check: `40 + 24 + 11 + 7 = 82`. | High; “expired” does not mean inaccessible. |
| Exactly one READY asset is publicly unavailable and referenced: `images/room1-thumbnail-214a70f7-d8796b4e.png`, one displayed relation. | Admin row showed READY, `PUBLIC_HTTP_404`, and one relation. | High for the relational projection; the list does not include JSON-only references. |
| All 10 MISSING rows and all 7 PENDING rows display zero relations. | Admin table rows. | Insufficient as deletion proof: the list omits JSON references, and the current “complete” extra-reference scan itself misses draft-only Showroom placements plus accepted legacy/key-only gallery aliases. |
| Seven recent PENDING rows are uploads that were created but never completed or cancelled. | Production audit: five IMAGE and two MODEL `upload.create` events on 2026-08-03; no matching later `upload.complete` or `upload.cancel` events. Their count and kinds match the seven current PENDING rows. | High for lifecycle break point; audit metadata does not prove whether the cause was navigation, network failure, explicit Pending selection, or another client interruption. |
| Two additional unmatched MODEL creates from 2026-07-28 are the leading explanation for the two `studiokinh` rows later marked MISSING. | Production audit totals: 63 creates, 54 completes, 0 cancels; nine unmatched. Seven later creates match the current PENDING split, leaving the two 2026-07-28 creates as candidates for the two models now MISSING. | Strong hypothesis, not identity proof; exact audit target IDs must be joined to Asset IDs/keys in the cleanup inventory. |
| Asset rows are created before R2 upload and completion. | `backend/src/lib/uploadService.js:createUpload` inserts a PENDING Asset, then creates a staging key and presigned PUT. | Code-level fact. |
| A cancellation intentionally preserves an Asset row as MISSING. | `cancelUpload` deletes the staged object, then updates the Asset to MISSING; `uploads.integration.test.js` asserts this behavior. | Code-level fact and protected by an existing test. |
| A fresh attempt receives a distinct key. | `uniquifyKey` appends a UUID; `uploads.integration.test.js` asserts two create calls produce different keys. | Code-level fact. Retry can reuse an existing Asset only when the client retains and sends `assetId`. |
| Client-side unmount cancellation cannot be the cleanup authority. | Showroom upload UI aborts locally and calls `cancelUpload(...).catch(() => {})` during effect cleanup. Browser termination can prevent the request and errors are discarded. | Code-level fact plus standard failure mode; production audit’s zero cancels confirms it has not cleaned the observed uploads. |
| Current deletion/reference tooling is unsafe/incomplete for this production cleanup. | `cleanup-assets.js` checks only four relation families. `buildExtraAssetReferenceMap` adds more, but does not collect draft-only Showroom `placements[*].assetId`, gallery `imageAssetId`, or key-only gallery references accepted by `referencedAssets.js`/Showroom validation. `isAssetReferenced` also excludes preview source jobs. For PENDING, the script deletes only `asset.key`, while bytes may live at `metadata.upload.uploadKey`. | High; neither the script nor the present API guard is sufficient unchanged. |
| Validation can destroy staging-key evidence. | `validateAsset` replaces `metadata` with inspection metadata and sets it to `null` on missing storage objects. The two old incomplete uploads now marked MISSING may therefore no longer retain `upload.uploadKey`. | Code-level fact; the exact two rows must be inspected to confirm their stored metadata. |
| The bucket’s documented lifecycle rule does not clean these single-PUT staged objects. | `docs/OPERATIONS.md` records only “abort incomplete multipart uploads after seven days”; direct uploads use one presigned `PutObject`, not multipart. | High for the last verified provider state; re-verify Cloudflare before relying on it. |
| `validate all` cannot cover 82 rows in one call. | `VALIDATE_ALL_LIMIT = 50`; `validateAllAssets` selects one 50-row page. The UI calls it once and labels it “Validate all.” | Code-level fact. |
| Preview backlog is operational debt, not deletion evidence. | 50 MODEL/HDR rows show PENDING preview jobs. Docs state the GitHub hourly workflow is the normal consumer and the Render worker had not been provisioned as of 2026-07-26. | Queue state is verified in UI; provider/workflow execution status still needs explicit verification. |
| DB/R2 repair alone cannot prove public clients see the new state immediately. | Asset Worker sends ordinary assets with 24-hour max-age plus 7-day stale-while-revalidate and versioned keys with one-year `immutable` cache headers (`workers/asset-proxy/src/index.js`). | Code-level fact; active Cloudflare cache/purge capability and current cached objects still need provider verification. |
| Production DB recovery is not continuously guaranteed. | `docs/OPERATIONS.md` records a successful manual restore drill but no PITR or recurring backup on the free Render database. | High as of the recorded provider verification; must be rechecked before cleanup. Row-count equality from the old drill is not selective Asset-graph rollback proof. |
| An application write lock cannot revoke an already issued upload URL. | `backend/src/lib/uploadService.js:createUpload` returns a presigned upload after persisting the staging key; `r2StorageProvider.js:createPresignedUpload` signs a direct conditional R2 `PutObject`. That PUT bypasses Express, Prisma, and an application advisory lock until the signed capability expires. | Code-level fact. Production cleanup must prove that no issued capability can still write before its final inventory or mutation. |

## Safety invariants

1. A displayed “0 references” is never deletion authorization.
2. A READY asset is never deleted in the first cleanup wave.
3. `PUBLIC_UNAVAILABLE` triggers diagnosis/repair, not deletion.
4. `PUBLIC_EXPIRED` triggers revalidation, not deletion.
5. PENDING uploads younger than the approved TTL or lacking an owner decision
   are preserved.
6. Every candidate must pass a corrected canonical reference collector covering
   every accepted relational, draft/published JSON, legacy alias, and key-based
   reference. The present `assertAssetCanBeDeleted` is not sufficient. Final
   scan and mutation run under enforced write quiescence plus a transaction-
   aware lock/recheck; `AssetUsage` is reconciliation evidence, not authority.
7. DB rows, final objects, staging objects, preview jobs/outputs, quarantine
   copies, and public repair evidence are separate typed manifest sections.
   Missing one side never implies an action on another.
8. Production execution accepts exact allowlisted IDs/keys only; no status-only
   `deleteMany`, unbounded query, prefix-wide delete, or ad hoc SQL.
9. A production batch stops on any reference drift, count drift, storage error,
   failed smoke, or unexpected candidate.
10. Audit evidence, cleanup operation ID, approver/executor identities, request
    IDs, pre/post manifests, and checksums must survive the cleanup; secrets and
    signed URLs must not be stored.
11. Write quiescence includes upload capabilities already issued before the
    maintenance window. Stop new presigns, wait beyond the verified maximum
    signed-URL expiry plus clock-skew/in-flight grace, then repeat the complete
    staging inventory. If expiry or revocation cannot be proven, cleanup is
    `NO-GO`.
12. Every discovered typed section has its own explicit disposition (`KEEP`,
    `QUARANTINE`, `DELETE`, `RESTORE`, `REPAIR`, or `NO_OBJECT`). Discovery of
    an unapproved final, staging, preview, quarantine, or cache section blocks
    the candidate; no Asset-level action is inherited implicitly by its objects.

## Target classification

| Class | Current count | Initial disposition |
| --- | ---: | --- |
| Healthy READY + public verified | 40 | Keep. |
| READY + public verification expired | 24 | Keep and revalidate after fixing batch coverage. |
| READY + public unavailable | 1 | Keep; diagnose private R2 existence versus Worker/public-origin failure and repair the referenced thumbnail. |
| Recent incomplete PENDING upload | 7 | Quarantine for owner decision; complete/retry or expire after TTL. Do not delete merely because it is PENDING. |
| MISSING | 10 | Candidate for DB cleanup only after exact live-reference scan, metadata/staging-prefix inspection, and approval. |
| READY with zero displayed relations | 20 within the 37 displayed zero-relation rows (`37 - 7 PENDING - 10 MISSING`) | Keep in the first wave; later classify by full usage, duplicate evidence, and owner intent. |
| PENDING preview job | 50 | Repair/drain queue; do not treat the source Asset as garbage. |

## Dependency graph

```text
verified backups + evidence authority + maintenance window
              |
              v
complete read-only DB/R2/reference inventory
              |
              v
safe cleanup tooling + tests -> staging rehearsal
              |
              v
exact reviewed candidate manifests
              |
              v
drain issued upload capabilities + repeat inventory
              |
              v
production canary -> bounded batches -> post-cleanup reconciliation

upload-session contract -> idempotent clients -> TTL sweeper/lifecycle
              |                    |
              +---- observability <-+
```

## Phase 0: Establish an immutable baseline

### Task 0.1 — Re-verify provider and recovery state

Read provider dashboards/APIs with explicit production read authorization.
Verify the active Render database/service, Cloudflare account/bucket, Worker
route, R2 lifecycle/versioning policy, GitHub preview workflow, deployed commit,
and the identity of the cleanup approver/on-call owner.

Acceptance criteria:

- Exact provider resource IDs and deployed revisions are recorded outside Git.
- DB backup capability and R2 recovery/quarantine capability are known facts,
  not assumptions from repository files.
- The deployed maximum presigned-upload TTL, latest observable issuance source,
  clock-skew/in-flight grace, and any provider-side revocation mechanism are
  verified facts rather than repository defaults.
- A maintenance window and rollback owner are assigned.

Verification:

- Compare provider facts with `/api/health`, deployment settings, and the
  canonical operations document.
- Record redacted evidence timestamps and request/provider IDs.

Dependencies: None. Estimated scope: S. No writes.

### Task 0.2 — Create and prove a fresh database backup

Take a logical production dump, checksum it, restore it into a disposable
PostgreSQL 17 database, and reconcile cleanup-relevant tables by primary-key and
content manifests/hashes—not counts alone. Include Asset, AssetTag, AssetUsage,
AssetPreviewJob, Product/Environment/Showroom/ShowroomTemplate relations and
draft/published snapshots, audit, ownership, and actor attribution needed for
selective rollback.

Acceptance criteria:

- The dump has a SHA-256 checksum and restricted storage/retention handling.
- Restore succeeds into a disposable target; row counts, primary keys, selected
  canonical hashes, and FK/integrity checks match production.
- The restore procedure includes how to reinsert deleted Asset rows if rollback
  is required.
- A representative Asset graph (row, tags, usage, preview jobs, ownership, and
  snapshot reference) is selectively removed and restored in the disposable DB.

Verification:

- Use the existing `backup-db.sh`/`verify-restore.sh` procedure or the documented
  PostgreSQL 17 container fallback.
- Destroy the disposable restore only after the cleanup window closes.

Dependencies: Task 0.1. Estimated scope: S. Production read, local write.

### Task 0.3 — Capture exact DB and R2 manifests

Build a read-only inventory keyed by Asset ID. Include key, kind, status,
ownership, creator, timestamps, validation/public state, sanitized errors,
upload state/staging key, preview-job state, every live reference, stored
AssetUsage rows, private R2 HEAD metadata for final/staging keys, public HEAD or
Range result, and matching `uploads/<assetId>/` objects.

Acceptance criteria:

- All 82 rows appear exactly once; summary counts reproduce the Admin totals.
- Live reference scan and AssetUsage reconciliation are shown separately.
- Per-Asset R2 checks are exact-key/prefix bounded. A separate read-only global
  `uploads/` inventory is cursor-resumable and hard-capped by total objects,
  pages, bytes, and elapsed time so rowless staging objects can be discovered.
  An incomplete traversal marks the manifest incomplete and blocks approval.
- Output contains no credentials, cookies, tokens, or signed URLs.

Verification:

- Run `asset-usage:reconcile -- --environment production` read-only.
- Compare manifest counts against Admin and audit totals.
- SHA-256 checksum the redacted manifests.

Dependencies: Task 0.2. Estimated scope: M. No writes.

### Task 0.4 — Provision and prove the external evidence authority

Select and provision the append-only authority used for approval envelopes,
execution journals, audit copies, and result manifests. It must be outside both
the PostgreSQL rollback domain and the mutable application R2 bucket. Define
canonical signing/verification, credential separation, retention/WORM semantics,
read-back behavior, and what the executor does when the authority is unavailable.

Acceptance criteria:

- The executor can append and read back an authenticated record but cannot
  overwrite or delete an existing record with its cleanup credential.
- Signing/verification keys, retention, access ownership, availability failure,
  and redaction rules are documented without committing secrets.
- A drill proves that restoring the production DB and using application-bucket
  cleanup credentials cannot erase or alter the external approval/journal/result
  chain.

Verification:

- Append a disposable signed record, read it back, and verify its digest/signature.
- Attempt overwrite/delete with the executor credential and require denial.
- Restore a disposable DB snapshot and verify that the evidence record remains
  independently available and unchanged.

Dependencies: Task 0.1. Estimated scope: S. Provider/configuration approval is
required; this task does not authorize cleanup.

### Checkpoint A — Evidence gate

- Backup restore is proven.
- Provider state is verified.
- Exact DB/R2 manifests reconcile with the 82-row baseline.
- The external evidence authority and credential separation pass the append,
  denial, read-back, and DB-restore drill.
- Any discrepancy stops the cleanup plan for investigation.

## Phase 1: Make cleanup tooling safe before using it

### Task 1.1 — Replace incomplete reference checks with one authority

Build a versioned, exhaustive reference-shape matrix from every active reader
and normalizer—not only the currently incomplete deletion/usage collectors.
Cover relational IDs; draft/published Showroom placements; thumbnails;
galleries (`assetId`, legacy `imageAssetId`, key, `url`, `publicUrl`, and
`thumbnailUrl` forms); presets; hotspot media; preview source/output jobs;
legacy `Product.modelUrl` and `Environment.hdrUrl`; and direct Showroom
environment HDR key/URL forms. Resolve only known provider-origin URLs to safe
keys. Unknown snapshot versions or unparseable accepted shapes fail closed.
Make every collector accept an injected Prisma/transaction client. Keep
AssetUsage reconciliation as a second signal that can block but never authorize
deletion by itself.

Acceptance criteria:

- A candidate with any live reference is excluded and reported with ref type/ID.
- Every matrix row has draft/published/current/legacy fixtures and tests,
  including legacy model/HDR columns, gallery URL aliases, provider-origin URL
  resolution, unknown schema versions, and malformed values.
- PENDING/PROCESSING preview source jobs always block source deletion; terminal
  job cleanup is a separately classified, exact-ID action.
- Candidate generation is deterministic and stable by ID.

Verification:

- Focused backend tests for the candidate classifier and deletion guard.
- Existing asset usage projection and asset integration tests pass.

Likely files: `backend/src/lib/assetService.js`, a new/reworked cleanup service,
`backend/scripts/cleanup-assets.js`, focused tests. Estimated scope: M.

### Task 1.2 — Separate DB records, final objects, and staging objects

Change dry-run output into independently approved typed sections for Asset rows,
final objects, staging objects, preview jobs/outputs, quarantine copies, and
public verification/repair evidence. Resolve staging objects from preserved
metadata, bounded `uploads/<assetId>/` listings, and the capped global `uploads/`
inventory so validation’s metadata loss or a deleted DB row cannot hide them.

Acceptance criteria:

- PENDING cleanup identifies both `asset.key` and all exact staging keys.
- MISSING rows with lost upload metadata can still report candidate staging
  objects by Asset-ID prefix.
- Rowless global staging objects are reported and joined where possible; no
  object is deleted merely because it lacks an Asset row. Age, parsed identity,
  upload/session/audit linkage, and approval are required.
- An item cannot move between manifest sections without regenerating and
  reapproving the manifest checksum.

Verification:

- Unit tests cover present/missing final keys, preserved/lost upload metadata,
  multiple staging attempts, promotion leftovers, and unrelated prefix objects.
- R2 tests prove cursor resumption, total/page/time ceilings, incomplete-report
  fail-closed behavior, and exact-key mutation allowlisting. The current
  `listObjects(maxKeys)` is not treated as a total bound because it follows all
  continuation pages.

Likely files: cleanup service/script, R2 provider tests. Estimated scope: M.
Dependency: Task 1.1.

### Task 1.3 — Add manifest-driven, bounded, recoverable execution

Require an input manifest with exact IDs/keys and its checksum. Re-read every
row/reference/object under an enforced content/asset write-quiescence window.
The final corrected reference scan and DB mutation use the same injected
transaction client plus a cleanup/advisory lock observed by every endpoint that
can create an Asset reference. Inventory every writer—HTTP routes, upload
completion/validation, preview worker, cron/workflow, and maintenance/import
scripts—and require the same lock/gate or verified shutdown. Define isolation,
lock order, timeout, and section-specific precondition rechecks. Use
canary/batch limits and emit a result manifest. The first cleanup wave must not
pretend that the currently
unused `deletedAt` fields already provide soft deletion: DB-row recovery comes
from the proven dump plus exact row export, while any existing R2 bytes are
copied to a private quarantine prefix before source deletion if provider
versioning is unavailable. General Asset soft deletion is a later guarded
rollout in Task 3.4.

Before the final staging inventory, disable every path that can issue a new
presigned upload. Record the verified production TTL and the latest issuance
time without retaining URL/token material. Wait until every issued capability
is expired plus an approved clock-skew/in-flight grace, or prove a provider-side
revocation/credential-policy rotation. Then repeat the complete cursor-bounded
`uploads/` inventory. The freeze remains active through reconciliation; an
application lock alone is not sufficient because an already signed direct R2
PUT bypasses it.

Acceptance criteria:

- Default mode is dry-run; production apply requires environment, production
  allow, delete confirmation, manifest checksum, and maximum batch size.
- Any precondition drift skips the candidate and makes the command non-zero.
- The action is retry-safe and records deleted/skipped/failed independently.
- Rollback instructions are mechanically testable from the manifest/backup;
  quarantined bytes are restored by exact key, never by prefix-wide copy.
- Each operation has immutable operation/manifest IDs, approver and authenticated
  executor identities, and per-candidate outcomes. DB mutations write audit rows
  transactionally; R2 outcomes correlate to the same operation ID.
- Before any external mutation, persist a durable per-candidate execution
  journal/state machine. Exact-key R2 and DB steps are idempotent, record pre/post
  identity, and resume or compensate from journal + approved manifest after a
  crash; logs are never the recovery source of truth.
- Manifest approval uses canonical versioned serialization and binds target
  environment, operation/action, exact typed section, IDs/keys, DB row
  versions/hashes, R2 size/ETag/version identity, generation/expiry, and approver
  authentication to the digest. Any byte/precondition change requires a new
  approval; approver and executor are separated when policy requires.
- The approval envelope also binds the cleanup executable/build digest,
  reference-matrix/collector version, database migration/schema version, and
  deployed backend/Worker revisions; executor rejects any mismatch.
- Signed/checksummed journal, audit, approval, and result-manifest copies are
  durably written to an access-controlled append-only store outside the DB
  backup/rollback domain before continuation or rollback. A drill proves DB
  restore cannot erase the operational evidence.
- Public-facing object actions record cache class, deployed Worker policy, purge
  capability/result, and whether immutable-new-key publication is required.
  Origin/cache-busted checks and ordinary cached delivery are separate gates.
- Attempts to save/publish/reference Assets during the enforced quiescence
  window fail explicitly; a client-side agreement to “not upload” is not enough.
- Production apply proves zero outstanding upload capability: presign issuance
  is stopped, the maximum expiry/grace has elapsed or revocation is verified,
  and a repeated complete staging inventory shows no late object. Unknown TTL,
  incomplete inventory, or a newly appearing key is an unconditional stop.

Verification:

- Tests cover stale manifests, changed references, partial R2 failure, DB
  failure after storage action, concurrent draft autosave/publish, advisory-lock
  behavior, every non-HTTP writer, crash injection after each journal/R2/DB
  boundary, repeated execution, compensation, and rollback.
- A late-PUT test uses a URL issued before quiescence and attempts upload before
  and after final precheck, quarantine, R2 delete, and DB delete. Any successful
  write is detected, blocks/halts the batch, and cannot leave an untracked or
  resurrected object.
- Quarantine uses collision-free immutable private keys and is verified by
  source/destination SHA-256 over streamed bytes (or a provider checksum whose
  cryptographic semantics are independently verified), plus size, content type,
  metadata, and deny-public-route check before source deletion. Multipart ETag
  is never integrity proof. Retention/legal hold and an exact-key restore drill
  that re-hashes restored bytes are part of the journal.
- No logs expose provider errors or secrets.

Likely files: cleanup service/script, tests, `docs/OPERATIONS.md`. Scope: M.
Dependency: Task 1.2.

### Task 1.4 — Fix full-library validation semantics

Keep per-request work bounded, but replace the misleading one-page behavior
with a cursor/job contract that reports total, processed, succeeded, failed,
remaining, and a stable run ID. Do not let one failure abort or hide the rest.

Acceptance criteria:

- A library of 82+ assets is each validated exactly once per run.
- Concurrent inserts/updates have documented snapshot or cursor semantics.
- UI progress and completion counts match the server result.

Verification:

- Service tests with 49, 50, 51, 82, failures, and concurrent updates.
- Admin component/E2E test verifies progress and final totals.

Likely files: `assetService.js`, admin routes/API/page, tests. Scope: M.

### Checkpoint B — Local/staging safety gate

- Focused tests pass for complete references, staging discovery, drift, retry,
  rollback, and 82-row validation.
- `npm run release:verify` passes on an isolated database.
- A staging rehearsal starts from a production-shaped fixture, produces the
  expected manifest, applies a canary, rolls it back, then applies the batch.
- Staging rehearsal proves the presign freeze/expiry protocol, repeated global
  staging inventory, and late-PUT stop behavior using the verified maximum TTL.
- Human review approves the exact production procedure and rollback artifacts.

## Phase 2: Clean the current production data

### Task 2.1 — Diagnose, do not delete, the referenced public 404

For `images/room1-thumbnail-214a70f7-d8796b4e.png`, compare private R2 HEAD,
final key, Worker URL/status/error code, Worker allowlist, and its complete
reference list. Restore/re-upload if the private object is missing; repair
Worker/key routing if private storage is healthy.

Acceptance criteria:

- Root cause is classified as private-object missing, public delivery failure,
  key mismatch, or stale DB state with direct evidence.
- The referenced surface is repaired or deliberately unpublished before any
  dependent record is changed.
- Public check becomes fresh/AVAILABLE and the consuming page renders.

Verification:

- Private HEAD plus public HEAD/Range GET.
- Browser smoke of the exact linked showroom/product surface, with both a
  cache-busted/origin-oriented probe and normal cached delivery. Restoration of
  a versioned immutable key prefers publishing a new key; same-key recovery
  requires a verified purge/wait policy.

Dependencies: Checkpoint B. Estimated scope: S. Separate approval for writes.

### Task 2.2 — Resolve the seven incomplete uploads with the owner

Present each PENDING row with filename, timestamps, creator, every discovered
staging attempt, final object, preview source/output, quarantine state, public
cache evidence, and audit event. The owner chooses `complete/retry` or `discard`;
absence of a decision preserves the item until the approved TTL. Each typed
section receives its own disposition; a row-level decision never implicitly
authorizes object deletion.

Acceptance criteria:

- Every row has a recorded disposition and approver.
- Completion uses the existing Asset/session identity and validates the actual
  bytes; it does not create a fresh duplicate.
- Discard candidates receive an exact row export and explicit actions for the
  DB row, every staging attempt, final key, preview source/output, quarantine
  copy, and public cache. Every existing byte set selected for removal is
  integrity-verified and quarantined before independently approved deletion;
  they do not rely on the not-yet-active soft-delete contract.
- A discovered typed section without an approved action blocks the candidate.

Verification:

- Completed rows become READY with fresh public verification.
- Discarded rows disappear from active lists but remain recoverable through the
  grace period; no staging object is left untracked.

Dependencies: Task 0.3 and Checkpoint B. Estimated scope: S.

### Task 2.3 — Remove approved, unreferenced MISSING rows by canary

Recompute all references and storage facts for the 10 MISSING rows. Exclude any
row with a live reference, ambiguous ownership, a recoverable intended staging
object, a PENDING/PROCESSING preview source job, or an owner hold. Terminal
preview-job removal is a separate typed, exact-ID decision—not an implicit
cascade. Apply one approved canary, verify, then batches of at most five exact
IDs under the enforced write-quiescence/locking protocol.

Acceptance criteria:

- Candidate manifest contains exact Asset IDs/keys and zero live references.
- Canary causes only the expected Asset/tag/usage changes and separately
  approved terminal preview-job changes; no active job disappears by cascade.
- Each batch result count equals the approved candidate count; otherwise stop.

Verification after canary and every batch:

- Re-run reference/usage reconciliation.
- Recount Asset/status/preview rows and inspect audit/request IDs.
- Smoke Admin, public catalogs, affected products/showrooms, and Worker URLs.

Dependencies: Tasks 0.3, 1.3, and owner approval. Estimated scope: S per batch.

### Task 2.4 — Revalidate expired assets and repair preview operations

After the complete validation runner is deployed, revalidate the 24 expired
assets and classify actual failures. Separately verify GitHub workflow runs,
secrets, queue depth, and oldest age; then drain preview jobs under the existing
idempotent worker contract. Validation and preview drain are two independently
approved typed operations because both write DB state and preview drain creates
R2 outputs. Each uses its own durable journal, cursor, canary, batch ceiling,
and stop criteria.

Acceptance criteria:

- The original canonical 82-ID baseline reconciles exactly once into
  `RETAINED`, `REPAIRED`, `DISCARDED`, or `DELETED`, with no missing/extra ID.
- Every ID in the canonical post-cleanup active-Asset manifest receives exactly
  one terminal validation result for the same run. The expected total is derived
  from that manifest, not hard-coded to 82 after approved deletions.
- Expired is replaced by AVAILABLE/UNAVAILABLE with fresh timestamps.
- Preview oldest age returns below the documented 10-minute target or a tracked
  provider/configuration blocker is recorded.

Verification:

- Baseline disposition totals, post-cleanup active-manifest validation totals,
  and `preview:queue:report` before/after.
- No new console/network errors and no source Asset is deleted as preview repair.
- Stop on DB/R2/public/count drift, an unexpected job state/error, or any result
  outside the exact approved validation/job manifest.

Dependencies: Tasks 1.4 and 2.1–2.3. Estimated scope: S.

### Checkpoint C — Production cleanup complete

- Post-manifest reconciles with pre-manifest minus only approved IDs/keys.
- Every original baseline ID has exactly one retained/repaired/discarded/deleted
  disposition, and every post-cleanup active ID has one terminal validation
  result in the approved run.
- Zero unapproved reference changes and zero untracked staging objects.
- No late PUT or delayed resurrection appears in the post-cleanup rescan.
- All public failures are repaired or explicitly accepted with an owner.
- External evidence read-back, audit artifacts, backup, rollback window, and
  quarantine expiry are recorded.

## Phase 3: Prevent recurrence

### Task 3.1 — Introduce a first-class AssetUpload session

Follow the repository’s separate avatar-upload pattern: create an upload-session
row with state, owner, staging/final keys, declaration, expiry, every issued
presigned capability expiry/generation, a scoped idempotency key, payload hash,
and timestamps. Do not create the Asset row until completion validates and
promotes the object. A retry resumes the same session; cancel/expiry does not
manufacture a MISSING Asset.

Because the current validator requires a persisted Asset, first extract a pure
staged-object inspection contract. Treat promotion plus DB creation as an
idempotent saga, not an impossible cross-system transaction: persist the claimed
session transition, promote/copy by exact keys, create the Asset transactionally,
and let retry/reconciliation finish or quarantine any partial state.

Acceptance criteria:

- States and allowed transitions are explicit (`PENDING`, `UPLOADING`,
  `VALIDATING`, `COMPLETED`, `FAILED`, `CANCELLED`, `EXPIRED`).
- Exactly one Asset can be produced by one session/idempotency key.
- Database constraints enforce a unique idempotency key in its tenant/owner
  scope and a unique nullable session-to-Asset link; concurrent workers cannot
  both create an Asset after observing no existing row. Replaying the same key
  with a different payload hash returns a conflict.
- Complete is idempotent under retries/concurrency; cancel and expiry are safe.
- Failure after R2 promotion but before DB commit is detectable and repairable;
  it cannot leave an unowned final object indefinitely.
- Migration is additive and old upload-created Assets remain readable/retryable.

Verification:

- State-machine and integration tests cover lost response, double submit,
  concurrent complete/cancel, expiry during upload, and server restart.
- Real-database concurrency tests prove duplicate session/Asset inserts lose on
  the unique constraints and return the documented idempotent/conflict result.
- Staging fixture cleanup leaves zero Asset rows for cancelled/expired sessions.

Likely files: Prisma schema/migration, upload service/routes/schemas, tests,
canonical docs. Estimated scope: M after vertical slicing.

### Task 3.2 — Make frontend retries idempotent across navigation

Return `uploadId` rather than treating a provisional Asset as durable. Persist
the in-flight session ID for the current operation, resume it after reload, and
never start a new session from a generic retry button unless the old session is
terminal. Keep client cancel as UX only; server expiry remains authoritative.

Acceptance criteria:

- Repeated clicks and lost responses reuse the same upload session.
- Reloading during upload offers resume/discard and does not create a new Asset.
- Every upload surface uses the same lifecycle helper.

Verification:

- Unit/E2E tests for asset page, Product gallery/capture, Product model, and
  Showroom MODEL/IMAGE upload surfaces.

Likely files: admin API/upload helper and upload UI surfaces. Scope: M.
Dependency: Task 3.1.

### Task 3.3 — Add server-owned expiry and storage lifecycle defense

Implement a bounded sweeper for expired upload sessions plus exact staging
objects. Do not configure an age-only lifecycle rule over the active `uploads/`
prefix: provider lifecycle cannot know about extended/resumable sessions, holds,
or pending reconciliation. If lifecycle defense is approved, the application
sweeper first proves a session terminal-expired with no hold/recovery state and
moves/copies its object into a dedicated generation/prefix used only for
terminal-expired objects; lifecycle applies only there. Application state and
journal remain the source of truth.

An object is not eligible merely because the session TTL elapsed. Persist the
maximum expiry for every issued capability/attempt and prohibit quarantine or
delete until all expiries plus clock-skew/in-flight grace have elapsed. Re-HEAD
the exact key under the recorded generation/content preconditions immediately
before mutation, and run a delayed rescan after deletion to detect resurrection
by a late PUT.

Acceptance criteria:

- Sweep is dry-run by default, bounded, retry-safe, and reference/session aware.
- Schedule failure is observable; missing secrets fail loudly rather than
  reporting success while skipping.
- R2 lifecycle cannot match active `uploads/` or final `models/`, `images/`, or
  `environments/` keys and cannot see an object before its terminal-expired
  transition is durably journaled.
- Eligibility requires terminal state, no hold/recovery, all issued capability
  expiries plus grace elapsed, and an unchanged generation/content precondition.

Verification:

- Time-controlled tests and staging objects across session and signed-capability
  expiry boundaries, including PUT immediately before/after expiry, deletion,
  restart, retry, and delayed resurrection scan.
- Provider rule is read back after apply and a disposable staging object proves
  expected behavior before production enablement.

Dependencies: Task 3.1 and provider approval. Estimated scope: M.

### Task 3.4 — Use soft deletion and grace-period hard deletion for Assets

Activate the existing `deletedAt/deletedByUserId` fields for operator deletion.
Hide soft-deleted rows from active reads, keep exact recovery metadata, and let
the existing retention framework hard-delete only after the approved grace
period and a fresh complete reference check.

Acceptance criteria:

- Delete is reversible during the grace window.
- Referenced Assets cannot be soft- or hard-deleted.
- Every active Asset read, picker, resolver, validator, duplicate scan, publish
  path, and public serializer excludes `deletedAt != null`; restore rechecks key
  uniqueness and ownership before making the row active again.
- Hard deletion handles final/staging/quarantine objects explicitly and records
  partial failures for retry.
- Public object deletion/restore follows the typed cache/purge or immutable-new-
  key policy; DB/R2 agreement alone is not completion.

Verification:

- Integration tests for delete/restore/retention, JSON-only references,
  preview jobs, and partial storage failure.

Dependencies: Task 1.1. Estimated scope: M.

### Task 3.5 — Add duplicate prevention and controlled reuse

Keep current ETag+size detection advisory, but surface it before content is
linked and provide an explicit “reuse existing” choice within the same tenant.
Use idempotency keys for request replay; do not automatically merge assets based
only on ETag because the code explicitly does not treat it as a cryptographic
identity.

Acceptance criteria:

- Request replay never creates a second Asset.
- Cross-tenant candidates are never exposed or reused.
- Byte-identity ambiguity never causes automatic destructive merging.

Verification:

- Existing duplicate tests plus replay, tenant-isolation, and operator-choice
  tests.

Dependencies: Tasks 3.1–3.2. Estimated scope: S.

### Task 3.6 — Add lifecycle observability and operating gates

Expose count/oldest-age metrics for open upload sessions, expired sessions,
unmatched create/complete events, staging objects without sessions, stale
PENDING Assets during migration, validation coverage/failures, public
availability, and preview queue. Alert destinations and owners must be explicit.

Acceptance criteria:

- Alerts exist for oldest open upload beyond TTL, any orphan staging object
  beyond grace, validation run incomplete, and preview age above 10 minutes.
- Metrics contain IDs/counts only where possible and no signed URLs/PII.
- Admin triage links to filtered exact records and distinguishes repair from
  deletion candidates.

Verification:

- Synthetic staging failures trigger and then clear each alert.
- Runbook identifies owner, response, safe command, and escalation path.

Dependencies: Tasks 3.1 and 3.3. Estimated scope: M.

### Checkpoint D — Recurrence prevention complete

- Interrupted, cancelled, expired, retried, and duplicated uploads have E2E
  coverage and leave no unintended Asset rows or staging objects.
- Cleanup/retention is scheduled, bounded, observable, and proven in staging.
- Full backend/frontend/Worker gates and root `npm run release:verify` pass.
- Canonical `PROJECT`, `OPERATIONS`, `ROADMAP`, and `DECISIONS` docs are updated
  only where the resulting contracts/current state/remaining work changed.

## Rollout order

1. Evidence, recovery, and external evidence-authority gates.
2. Safe cleanup tool and complete validation runner.
3. Staging rehearsal, late-PUT test, and rollback proof.
4. Repair the referenced 404 under its separate approved operation.
5. Freeze presign issuance; drain verified TTL plus grace and repeat the complete
   staging inventory before any PENDING/MISSING mutation.
6. Resolve seven PENDING rows with owner decisions.
7. One MISSING canary, then batches of at most five.
8. Reconcile the baseline, revalidate the active manifest, and repair the
   preview queue through separate approved operations.
9. Ship AssetUpload sessions behind a server/client compatibility rollout.
10. Enable the sweeper, then verified R2 lifecycle defense.
11. Enable soft-delete retention and observability alerts.

## Rollback triggers

- Any candidate gains a live reference or differs from the approved manifest.
- Any unexpected DB row, R2 key, thumbnail, preview, Product, Environment, or
  Showroom changes.
- Public smoke or Admin asset loading fails.
- Storage deletion succeeds but DB action fails without an automatic recovery
  record, or vice versa.
- Candidate/result counts do not match exactly.
- Backup restore or quarantine recovery cannot be demonstrated.

On trigger: stop the batch, preserve logs/request IDs, restore DB rows from the
verified dump/manifest as applicable, restore quarantined objects, re-run
reference/usage reconciliation, and repeat public smoke before resuming traffic.

## Verification command families

Exact new test filenames will be selected during implementation, but each slice
must run focused tests first and then the broad gate:

```powershell
cd backend
node --test test/uploads.integration.test.js test/assets.integration.test.js test/retentionService.integration.test.js
npm test

cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

cd ..
npm run release:verify
```

Production read-only commands must include explicit environment/read gates.
Production writes/deletes are deliberately absent from this plan’s copy-paste
section; they are generated only after the approved manifest and staging
rehearsal exist.

## Decisions still requiring human/provider confirmation

- Retention windows for incomplete uploads, quarantine, and soft-deleted Assets.
  Proposed starting points: upload session 24 hours, quarantine 7 days,
  soft-deleted Asset 30 days; these are policy choices, not verified requirements.
- Whether the seven current incomplete uploads should be completed or discarded.
- Whether the eight older non-upload MISSING records were intentionally retired
  or need restoration from an external source.
- Whether production R2 supports/has versioning or another recovery mechanism;
  if not, approve the private quarantine-copy cost.
- Which external append-only/WORM evidence authority, signing key owner,
  retention period, and failure behavior are approved.
- How uploads are operationally frozen during the cleanup window, the verified
  production presigned-upload TTL, clock-skew/in-flight grace, and whether
  provider-side revocation is available. The current repo has no verified
  production upload-maintenance flag, so an application lock cannot be assumed
  to revoke issued URLs; exact post-expiry inventory remains mandatory.
- Cleanup approver, incident owner, and alert destination.
- Whether READY duplicates/unreferenced assets should be addressed in a later,
  separately approved campaign. They are excluded from the current delete wave.

## Phase 4: Clean the current R2 library and rebuild production content

### Task 4.1 — Freeze and classify the current library

Generate a versioned manifest containing every exact key, size, SHA-256,
semantic kind, structural MODEL signature, public-read result, keeper key, and
disposition. Near-duplicate MODEL decisions require matching geometry plus a
rendered/semantic review; name or byte size alone is not deletion evidence.

Acceptance criteria:

- All 147 baseline objects appear exactly once as `KEEP`, `MAP`, `QUARANTINE`,
  or `DELETE`; totals and hashes reproduce the read-only baseline.
- Every exact duplicate group has one stable safe-relative keeper key.
- Orphan `public/previews/` objects are separated from reusable product images;
  no preview is retained merely because its HTTP request succeeds.
- `studio-2`, room-shell, and visually similar textured models receive explicit
  human-readable keeper rationale.

Verification: regenerate the manifest twice against unchanged R2 and require an
identical canonical digest. Dependency: current baseline. Scope: M.

### Task 4.2 — Implement and rehearse recoverable R2 cleanup

Add the missing production executor around the existing inventory contracts.
It must freeze new presigns, prove zero active capabilities/sessions, copy every
candidate to a non-public quarantine/archive key or off-host archive, stream
verify SHA-256, append a journal, delete only exact manifest keys in batches,
and support restore rehearsal before production apply.

Acceptance criteria:

- Dry-run is default; production apply requires exact manifest digest, cleanup
  operation ID, expected runtime/storage fingerprints, and two explicit flags.
- A changed/new/missing object, failed quarantine readback, active capability,
  or late PUT aborts before deletion.
- One-object restore and one-object canary delete/reconcile pass before larger
  batches; no prefix or status bulk delete exists.

Verification: focused failure-injection tests, disposable staging/local R2
rehearsal, backup/restore drill, and adversarial review. Dependency: Task 4.1.
Scope: M per vertical slice.

### Task 4.3 — Apply cleanup and reconcile storage

Delete the accidental `ZZZZ` draft through an audited application/service path,
apply the exact R2 cleanup manifest, then inventory again after the late-write
window. Retain one canonical original for every useful model/environment/image;
do not retain obsolete preview jobs or duplicate aliases.

Acceptance criteria:

- DB has no placeholder/stale content and R2 has no unapproved duplicate,
  near-duplicate, upload, quarantine-residue, or orphan-preview object.
- Every removed key is recoverable during the agreed quarantine window and is
  present in pre/result journals with matching SHA-256.
- Public reads work for every keeper and fail for every deliberately removed
  original key after cache reconciliation.

Verification: post-apply inventory/hash diff, API health, public Worker probes,
and restore canary. Dependency: Task 4.2. Scope: M.

### Task 4.4 — Build authoritative R2-to-domain seed mapping

Create an idempotent, production-gated seed/import tool that registers retained
R2 keys as validated Assets and builds coherent Vietnamese catalog content. It
must use current AssetUploadSession/service contracts or exact existing-object
registration, never the disabled legacy provisional-upload route.

Acceptance criteria:

- At least 20 distinct published Products cover the retained useful MODEL
  library; shared byte-identical models use one Asset rather than duplicate R2
  objects.
- At least 6 READY Environments and 6 published Showrooms cover all showroom
  space types, with 4–8 placements, thumbnails, descriptions, navigation,
  hotspots, galleries, variants/materials, and valid published snapshots.
- Stable IDs/slugs and upserts make a second run a no-op; no public URL is stored
  where an asset key/ID is required.

Verification: dry-run/apply/idempotency tests, full validation run, usage
projection parity, content audit, and public API projection checks. Dependency:
Task 4.3. Scope: split into Asset, Product, Environment, and Showroom slices.

### Task 4.5 — Populate Admin and Account operational screens

Seed representative organizations, disabled/sample users, review history,
audit-safe content actions, and customer library/history data. Enable account
flags in dependency order only after storage capabilities and STAFF/CUSTOMER
session isolation pass. Any active demonstration account uses a generated strong
temporary credential stored outside Git and must require controlled handoff.

Acceptance criteria:

- Admin overview, reviews, products/editors, showrooms/editor, environments,
  assets, audit, organizations, users, profile, and security screens each have
  valid representative state without fake secrets or broken foreign keys.
- Account registration/login, profile/security, favorites, recent history, and
  privacy screens work with an isolated CUSTOMER session; avatar stays disabled
  unless private R2 read/write and cleanup are proven.
- Feature flags are rolled out registration → profile → library → history →
  avatar, with health and rollback checks after each step.

Verification: role/tenant tests, real-browser account flow, session/CSRF
isolation, and production smoke. Dependency: Task 4.4. Scope: split by feature.

### Task 4.6 — Full-screen production completion audit

Exercise every route with real production data: public home/catalog/detail/3D
viewer/showroom detail/viewer, all Admin routes above, and every enabled Account
route. Verify CRUD and Internet download/upload through the supported Admin
workflow, then reconcile DB, R2, public cache, and browser output.

Acceptance criteria:

- Create/edit/publish/unpublish/delete/restore/upload/validate flows have direct
  evidence and leave no orphan object or stale reference.
- No console errors, failed asset requests, broken thumbnails, invalid 3D scene,
  or empty data screen remains unless the empty state is the feature's intended
  result.
- Root release gate, targeted production smoke, final manifests, and backup
  restore all pass.

Verification: targeted tests first, `npm run release:verify`, production browser
matrix, API/R2 inventories, and requirement-by-requirement completion audit.
Dependency: Tasks 4.3–4.5. Scope: multiple bounded verification slices.

## Definition of done

- Current production has no unapproved PENDING/MISSING records, no untracked
  staging objects, and no referenced public 404.
- Every removed ID/key is present in approved pre/result manifests and can be
  explained by audit/reference/storage evidence.
- Validation covers the entire library and preview operations meet the recorded
  queue-age target.
- No issued upload capability can mutate a cleanup candidate during execution;
  post-expiry inventory and delayed rescan contain no late/resurrected object.
- Future interrupted/cancelled/expired uploads do not create Asset rows;
  retries are idempotent and automated expiry is observable.
- Approval, journal, audit, and result evidence remains authenticated and
  readable outside both DB rollback and application-bucket cleanup credentials.
- Cleanup is recoverable, bounded, reference-safe, tested, documented, and
  proven in staging before production use.
- R2 contains one approved canonical object per retained content identity and no
  unapproved exact/near duplicate or orphan preview.
- Production DB maps retained assets to a rich, internally consistent catalog;
  every public/Admin/enabled Account screen has verified representative data and
  CRUD/upload/viewer behavior.
