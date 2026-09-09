# Current Todo: Customer Account Experience

- [ ] Verify and deliberately set production account capability configuration and external prerequisites.
- [ ] Add public desktop/mobile/footer Account entry and capability-driven signed-in menu.
- [ ] Implement one safe `returnTo` contract for password and Google auth.
- [ ] Complete full-page registration, verification, recovery, profile, avatar, security, privacy, favorites and history flows.
- [ ] Add accessible login modal for Favorite, review and comment intents with safe one-time continuation.
- [ ] Verify email, Google and Community write flows in staging; obtain explicit authorization before any production write smoke.
- [ ] Run focused regressions, lint/build and the final unchanged-candidate release gate before staging deploy.
- [ ] Deploy immutable staging and production candidates; run one controlled account smoke in each environment.
- [ ] Update canonical docs with verified capability state and operating procedure.

---

# Controlled Asset Cleanup Todo

Last updated: 2026-08-12. Production cleanup, content rebuild, Internet asset
acquisition, and data seeding are authorized, subject to the exact manifest,
recovery, presign-drain, bounded-batch, and verification gates in `plan.md`.

## Current VPS baseline

- [x] Count all current DB entities: 0 Assets/Environments/Showrooms, 1 accidental `ZZZZ` draft Product, 1 SYSTEM_ADMIN.
- [x] Inventory every active R2 namespace: 147 objects, 1,058,911,783 bytes; uploads/quarantine/profile namespaces empty.
- [x] Stream SHA-256 every object: 75 unique contents, 54 exact-duplicate groups, 599,841,752 exact-duplicate bytes reclaimable.
- [x] Inspect all 30 unique MODEL contents: two cross-hash geometry duplicate groups identified; `studio-2` generations still need visual keeper review.
- [ ] Persist and checksum the canonical pre-cleanup manifest outside Git.
- [ ] Obtain the required adversarial plan/executor review and reconcile findings.

## Current cleanup and data rebuild

- [ ] Implement presign freeze plus manifest/journal/quarantine cleanup executor and failure-injection tests.
- [ ] Rehearse one-object quarantine/delete/restore and late-PUT stop behavior outside production.
- [ ] Classify all 147 objects and approve keeper/delete rationale for exact and near duplicates.
- [ ] Delete the accidental `ZZZZ` Product through an audited service path.
- [ ] Apply one production R2 canary, reconcile, then bounded batches; repeat inventory after late-write window.
- [ ] Build an idempotent existing-R2 Asset/Product/Environment/Showroom seed tool using current contracts.
- [ ] Seed at least 20 Products, 6 Environments, and 6 Showrooms with complete thumbnails, variants, hotspots, galleries, placements, and navigation.
- [ ] Seed representative organizations/users/reviews/audit/customer library data without committing credentials.
- [ ] Roll out account flags in dependency order; keep avatar disabled until private R2 cleanup is proven.
- [ ] Verify every public, Admin, and enabled Account screen plus CRUD/upload/validation/3D viewer flows.
- [ ] Reconcile final DB/R2 manifests, restore backup, run `npm run release:verify`, and complete the requirement audit.

## Evidence and recovery

- [ ] Verify active Render, PostgreSQL, R2, Worker, GitHub workflow, deployed revision, and owners. (Runtime/revisions verified; incident/alert owner remains unset.)
- [ ] Take, checksum, restore, hash/reconcile, and selectively rollback-test a fresh production DB backup. (Fresh restore/hash reconciliation passed; selective graph rollback remains.)
- [x] Generate the current 79-row typed DB/final/staging/preview/public/audit manifest; it is correctly incomplete before the upload-session migration and AssetUsage parity.
- [x] Inventory the global `uploads/` prefix read-only with cursor and hard total/page/time caps (zero objects observed in the captured production scan).
- [x] Run read-only AssetUsage reconciliation: 209 live references were missing from the projection, so projection parity blocks cleanup authorization.
- [ ] Agree maintenance window, rollback owner, and retention policy.
- [ ] Select/provision the external append-only evidence authority and prove append/read-back, overwrite/delete denial, credential separation, and DB-restore independence.

## Tooling safety

- [x] Build a corrected reference collector covering draft placements, legacy/key galleries, and preview jobs.
- [x] Report DB, final, staging, preview, upload-session, quarantine, and public-repair candidates separately.
- [ ] Discover lost staging keys through bounded `uploads/<assetId>/` listings.
- [x] Require exact manifest/inventory checksum, allowlisted IDs/keys, live drift recheck, runtime revision bindings, and bounded evidence scans.
- [x] Require fresh inventory plus explicit write quiescence/presign freeze in approval; the apply executor and external lock authority remain unimplemented.
- [ ] Stop presign issuance, verify the production maximum TTL, wait through TTL plus skew/in-flight grace (or prove revocation), then repeat the complete `uploads/` inventory.
- [ ] Add late-PUT tests across final precheck, quarantine, R2 delete, and DB delete; any resurrected/new object must halt the batch.
- [ ] Add cleanup operation/approver/executor identity and transactional per-candidate audit.
- [x] Bind approval to executable, collector/reference matrix, schema, DB/storage identity, and deployed backend/Worker revisions.
- [ ] Persist signed evidence to append-only storage outside the DB rollback domain.
- [ ] Verify quarantine/restore integrity with streamed SHA-256, not ETag alone.
- [ ] Add quarantine/soft-delete and mechanically tested rollback.
- [x] Fix full-library validation to cover 82+ rows with progress and per-item failures.
- [ ] Pass focused tests, full release verification, and staging apply/rollback rehearsal. (Final safety suites pass 32/32; the last broad backend run passed 778/778 before the final two guarded policy edits. The clean-branch root release gate and staging apply/rollback remain.)

## Current production cleanup

- [ ] Diagnose and repair the referenced `room1-thumbnail` public 404; do not delete it.
- [ ] Obtain complete/retry/discard decisions for all seven incomplete uploads.
- [ ] Record independent dispositions for each PENDING row's DB row, every staging attempt, final key, preview source/output, quarantine copy, and public cache; block on any unapproved section.
- [ ] Recompute live references and storage facts for all ten MISSING rows.
- [ ] Approve an exact MISSING canary candidate and expected side effects.
- [ ] Execute one canary, reconcile, and run public/Admin smoke.
- [ ] Execute remaining approved candidates in batches of at most five with a stop gate after each.
- [ ] Reconcile every original baseline ID into retained/repaired/discarded/deleted, then validate every post-cleanup active-manifest ID exactly once in a separately approved, journaled canary/batch operation.
- [ ] Drain previews as a separately approved, journaled R2-writing canary/batch operation.
- [ ] Produce and checksum the post-cleanup manifest; retain rollback artifacts through the grace period.

## Recurrence prevention

- [x] Add a first-class `AssetUpload` session and additive migration.
- [x] Add DB-enforced scoped idempotency and unique session-to-Asset constraints, payload-conflict behavior, and persisted presigned expiry/generation per attempt.
- [x] Create the durable Asset only after successful validation/promotion.
- [x] Make create/complete/cancel/expire/retry idempotent and concurrency-safe.
- [ ] Update every frontend upload surface to resume the same session across retry/reload.
- [x] Add a bounded server-owned expiry sweeper.
- [x] Gate sweeper eligibility on terminal state, no hold/recovery, all signed capabilities expired plus grace, and unchanged object generation; perform a delayed resurrection rescan.
- [ ] Implement a DB-backed presign freeze, drain all capabilities plus grace, and prove held/recovery objects survive controlled R2 cleanup. R2 has no atomic conditional delete; HEAD→DELETE and age-only lifecycle remain forbidden outside the freeze.
- [ ] Activate reversible Asset soft deletion plus guarded hard-delete retention.
- [ ] Surface tenant-safe duplicate reuse without automatic ETag merging.
- [ ] Add upload/staging/validation/public/preview metrics, alerts, owner, and runbook.
- [ ] Keep the production avatar/profile rollout disabled until the R2 presign-freeze cleanup executor, queue monitor, and staging cleanup/rollback proof exist.
- [ ] Update canonical docs for the final contracts and provider procedure.

## Final gates

- [ ] Interrupted/cancelled/expired/retried upload E2E tests leave no garbage.
- [x] JSON-only and relational reference deletion guards pass, including draft/published product model snapshots; legacy HTTP deletion is disabled.
- [ ] Partial R2/DB failures are retryable and recoverable.
- [ ] Presign freeze, expiry/grace drain, repeated inventory, and late-PUT resurrection tests pass.
- [ ] Staging schedule/lifecycle failure triggers an observable alert.
- [ ] Backend, frontend, Worker, and `npm run release:verify` pass on the clean release candidate.
- [ ] Human review approves exact production manifests and rollback proof before GO.
