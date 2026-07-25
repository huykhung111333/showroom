# Production Readiness Todo

Legend: `[ ]` pending · `[~]` in progress · `[x]` complete · `[!]` blocked by
approval, a decision, provider access, or external evidence.

Detailed acceptance criteria and verification are in `tasks/plan.md`.

## Gate 0 — Baseline

- [x] G0-01 Approve `tasks/production-readiness-spec.md`.
- [x] G0-02 Assign the user as temporary owner for unresolved decisions.
- [x] G0-02 Re-baseline plan/todo against spec requirement IDs.
- [x] G0-03 Create isolated branch/worktree and preserve unrelated frontend work. `DEP-001`
- [x] G0-04 Run `npm run release:verify` from the clean implementation worktree. `DEP-001`
- [x] CP0 Confirm the clean baseline and no external mutation.

## Gate 1 — Deployment and security

- [x] G1-01 Split migration and server-start commands. `DEP-002`
- [x] G1-02 Add and verify Render pre-deploy migration. `DEP-002`
- [x] G1-03 Add frontend anti-framing policy. `SEC-001`
- [x] G1-04 Add baseline frontend security headers. `SEC-002`
- [x] G1-05 Classify dependency advisory reachability. `SEC-003`
- [x] G1-06 Remove reachable GLTF/runtime high advisories. `SEC-003`
- [x] G1-07 Add production dependency audit to release gate. `SEC-004`
- [x] CP1 Pass deployment/security checkpoint.

## Gate 2 — Public performance, API, and reliability

- [ ] G2-01 Trace the remaining public Three.js dependency edge. `PERF-001`
- [ ] G2-02 Remove Three.js from non-viewer public routes. `PERF-001`
- [ ] G2-03 Enforce total initial-route bundle budgets. `PERF-002`
- [ ] G2-04 Record approved LCP/CLS profiles. `PERF-003`
- [ ] G2-05 Introduce the public showroom-card projection. `API-001`
- [ ] G2-06 Enforce public showroom payload/query budgets. `API-002`
- [ ] G2-07 Enforce stable unique scene IDs. `QUA-001`
- [ ] G2-08 Make unexpected browser-console failures release-blocking. `QUA-002`
- [ ] G2-09 Bound health checks and remove probe quota coupling. `REL-001`
- [!] G2-10 Select and enforce one production preview-worker owner. `REL-002`
- [ ] CP2 Pass public performance/API/reliability checkpoint.

## Gate 3 — CUSTOMER account

- [ ] G3-01 Include the complete account matrix in E2E CI. `ACC-001`
- [!] G3-02 Select email provider and implement verification. `ACC-002`
- [!] G3-03 Implement secure password recovery. `ACC-003`
- [!] G3-04 Approve and implement export/closure policy. `ACC-004`
- [!] G3-05 Run separately approved staged flag rollout. `ACC-005`
- [ ] CP3 Pass account checkpoint.

## Gate 4 — Data, scale, and operations

- [!] G4-01 Obtain read access and verify provider configuration. `DEP-003`
- [!] G4-02 Approve RPO/RTO and perform restore drill. `DEP-004`
- [!] G4-03 Approve and implement retention policies. `DATA-003`
- [!] G4-04 Approve production SLOs. `OPS-001`
- [!] G4-05 Configure monitoring and prove alert delivery. `OPS-002`
- [!] G4-06 Approve production-content cleanup. `OPS-003`
- [!] G4-06 Approve and execute the physical-device matrix. `OPS-004`
- [ ] G4-07 Add the AssetUsage schema/projection slice. `DATA-001`
- [ ] G4-08 Backfill, reconcile, and cut over guarded deletion. `DATA-001`
- [ ] G4-09 Add versioned snapshot readers. `DATA-002`
- [ ] G4-10 Add current writers and idempotent snapshot migration. `DATA-002`
- [ ] G4-11 Add bounded stable cursor pagination. `SCALE-001`
- [ ] G4-12 Validate measured search indexes. `SCALE-001`
- [ ] CP4 Pass data/scale/operations checkpoint.

## Gate 5 — Maintainability and metadata

- [ ] G5-01 Add Showroom Editor characterization coverage. `MAINT-001`
- [ ] G5-02 Extract editor capabilities one slice at a time. `MAINT-001`
- [ ] G5-03 Split CSS ownership one surface at a time. `MAINT-002`
- [ ] G5-04 Correct form semantics and axe coverage. `META-001`
- [!] G5-05 Decide CSR/SEO scope and add route metadata. `META-002`
- [ ] CP5 Pass maintainability/metadata checkpoint.

## Final gate

- [ ] All approved checkpoints are complete.
- [ ] Clean release commit passes `npm run release:verify`.
- [ ] Staging, rollback, provider, restore, and monitoring evidence is current.
- [ ] Human release owner records final GO/NO-GO.
