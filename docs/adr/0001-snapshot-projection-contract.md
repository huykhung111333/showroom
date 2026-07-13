# ADR 0001 — Snapshot / projection contract for Product and Showroom

- Status: Proposed (2026-07-13)
- Related plan task: T22 (`tasks/plan-source-audit-remediation.md`)
- Supersedes/loops in: T8 (draft revision), T10 (atomic publish), T17 (AssetUsage)

## Context

Product and Showroom content currently exists in several representations that
can silently drift:

- Relational / live columns on `Product` / `Showroom` (e.g. `modelAssetId`,
  `thumbnailAssetId`, `status`).
- `ProductDraft.configSnapshot` / `ShowroomDraft.configSnapshot` — the editable
  working state (JSON).
- `ProductPublishedConfig.configSnapshot` / `ShowroomPublishedConfig` — the
  immutable-ish public snapshot (JSON), written at publish.
- A handful of dedicated Asset relations (model, thumbnail, HDR, placement).
- The backend public serializers (`serializePublishedProductConfig`, etc.).
- The frontend response validators / normalizers.

Adding one new visual field means editing multiple serializers/validators, and
a miss shows up as a field that "works in the editor but vanishes in public".
Reference IDs buried in JSON are also not indexable (see ADR 0002 / T17).

## Decision

1. **Draft snapshot is the canonical working state.** The editor reads and
   writes `*.Draft.configSnapshot`. Relational columns that also exist
   (`modelAssetId`, `thumbnailAssetId`, `status`, `publishedAt`) are a
   **projection** kept in sync at publish for query/index/joins — never a
   second source of truth for editable content.

2. **Published snapshot is the canonical public state.** Publish is a compile
   step: validate the draft, then write `*.PublishedConfig.configSnapshot` and
   refresh the relational projection **in one transaction** (already true for
   Product after T10). The public API serves from the published snapshot,
   falling back to relational columns only for legacy rows without a snapshot.

3. **One public serializer per entity is the public contract.** Draft-preview
   and published paths converge on the same field set so a field cannot exist
   on one path and not the other.

4. **Snapshots carry a `schemaVersion`.** New snapshots stamp the current
   version; a normalizer upgrades older snapshots on read. (Not yet
   implemented — next slice; see Consequences.)

5. **Reference extraction is centralized.** The set of Asset/Product references
   embedded in a snapshot is produced by one collector per entity
   (`referencedAssets.js` for Product; the Showroom collector for Showroom), so
   publish validation, the delete guard, and the future `AssetUsage` projection
   (ADR 0002) all agree on "what does this content reference".

## Roundtrip contract test

A field added to the draft must survive `draft → publish → public API`. The
contract is guarded by an integration test that publishes a rich draft and
asserts the public published config preserves every field
(`backend/test/snapshotRoundtrip.integration.test.js`). Extend that fixture
whenever a new snapshot field is introduced.

## Consequences

- Immediate (this ADR's slice): the roundtrip contract test exists and pins the
  Product draft→published→public field set.
- Next slices (not in this PR): add `schemaVersion` + read-time normalizer with
  a backfill; converge the Showroom draft/published serializers on a shared
  fixture; migrate remaining JSON-only references into the `AssetUsage`
  projection (ADR 0002). None of these may delete an existing representation
  until a backfill + parity check proves the replacement (plan T22 acceptance).
