# Database

Last audited: 2026-06-13

## Platform

- PostgreSQL
- Prisma 7 with `@prisma/adapter-pg`
- Schema: `backend/prisma/schema.prisma`
- Config: `backend/prisma.config.ts`
- Ten timestamped migrations currently exist.

Prisma validation passed on 2026-06-13.

## Models

| Model | Purpose | Important constraints/indexes |
| --- | --- | --- |
| Product | Product metadata and publish lifecycle | PK `id`; indexes `status`, `modelAssetId` |
| Asset | Storage-object metadata/validation | unique `key`; indexes `kind`, `status` |
| Environment | HDR/lighting preset and default | index `hdrAssetId`; partial unique DB index permits one default |
| Hotspot | Product marker/focus content | index `productId`; cascade with Product |
| TourStep | Ordered guided-tour content | unique `(productId, order)`; indexes product/hotspot |
| ProductColor | Product color variant | index `productId`; cascade with Product |
| ProductMaterial | Product material variant | index `productId`; cascade with Product |
| AuditEvent | Append-only important Admin mutation result | unique `requestId`; indexes timestamp/ID, action, target, success |

Enums:

- `ProductStatus`: `DRAFT`, `PUBLISHED`, `ARCHIVED`
- `AssetKind`: `MODEL`, `HDR`, `IMAGE`, `OTHER`
- `AssetStatus`: `PENDING`, `READY`, `INVALID`, `MISSING`

## Relations

```mermaid
erDiagram
  ASSET ||--o{ PRODUCT : "model asset"
  ASSET ||--o{ ENVIRONMENT : "HDR asset"
  PRODUCT ||--o{ HOTSPOT : has
  PRODUCT ||--o{ TOUR_STEP : has
  PRODUCT ||--o{ PRODUCT_COLOR : has
  PRODUCT ||--o{ PRODUCT_MATERIAL : has
  HOTSPOT ||--o{ TOUR_STEP : "optional reference"
```

Product -> config children uses cascade delete. TourStep -> Hotspot uses
`SET NULL`. Product/Environment -> Asset uses `RESTRICT`.

## Database-Level Rules

- TourStep duration must be positive.
- ProductMaterial roughness/metalness must be null or between 0 and 1.
- TourStep order is unique per Product.
- At most one Environment may have `isDefault=true`.
- Asset keys are unique.
- Audit request IDs are unique.

Cross-record publish/default validity is enforced in backend lifecycle services,
not entirely in database constraints.

## Migration History

1. Create Product.
2. Create Environment.
3. Add Product config child tables and relations.
4. Require Hotspot/TourStep descriptions.
5. Add variant defaults/preserve-original and tour order uniqueness.
6. Add duration/material value checks.
7. Add Product publish lifecycle; preserve existing Products as PUBLISHED.
8. Add one default Environment, preferring `dawn`.
9. Add Asset foundation, backfill Assets/relations, retain legacy keys.
10. Add append-only AuditEvent records and query indexes.

## Data Flow

- Admin writes are strictly validated before Prisma.
- Product config replacement uses transactions for coordinated child updates.
- Lifecycle services validate Product publication and default Environment rules.
- Important authenticated Admin mutation results are recorded after responses.
- Public serializers convert relative asset keys to provider public URLs.
- Seed creates `chair`, `table`, `dawn`, and `dusk`, then validates all assets.

## Rollout And Risks

- `Product.modelUrl` and `Environment.hdrUrl` are legacy mirrored key columns.
- Asset relations are canonical when present but nullable during rollout.
- A future migration may remove legacy columns only after production confirms
  full relation coverage and rollback no longer needs old code.
- Production database size, connection limits, backup schedule, replication,
  and restore status: **Unknown - requires user input**.

