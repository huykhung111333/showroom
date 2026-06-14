# API Reference

Last audited: 2026-06-14

Base path: `/api`. JSON request bodies are strict Zod schemas. Admin endpoints
require header `x-admin-api-key: <REDACTED>`.

## Common Behavior

- Successful create: `201`.
- Successful read/update/action: `200`.
- Successful delete: `204`.
- Invalid body/query/lifecycle: `400`.
- Missing/wrong Admin key: `401`.
- Not found: `404`.
- Conflict/unique/reference violation: `409`.
- Publish validation failure: `422`; response details contain structured
  `issues`.
- Oversized declared upload: `413`.
- Unexpected error: `500`.
- Error JSON includes `message` and `requestId`; validation errors may include
  `details.validationErrors`. The same request ID is returned in
  `x-request-id`.
- List endpoints accept bounded `limit` and `offset`; Asset lists also accept
  `kind` and `status`.

## Health And Static Storage

| Method | Route | Auth | Response |
| --- | --- | --- | --- |
| GET | `/api/health` | No | API, database, and storage readiness; `200` healthy, `503` unhealthy |
| GET | `/storage/*` | No | Local-provider static assets |

## Public Products

Only PUBLISHED Products are exposed publicly.

| Method | Route | Response |
| --- | --- | --- |
| GET | `/api/products` | Product summaries with resolved `modelUrl` |
| GET | `/api/products/:id` | One published Product |
| GET | `/api/products/:id/config` | Product plus colors, materials, hotspots, tour steps |
| GET | `/api/products/:id/colors` | Product colors |
| GET | `/api/products/:id/materials` | Product materials |
| GET | `/api/products/:id/hotspots` | Product hotspots |
| GET | `/api/products/:id/tour-steps` | Ordered tour steps |

## Product CRUD And Config Routes

These routes are mounted at `/api/products`; mutation methods require the Admin
key. Admin list/config reads use the separately protected routes below.

| Method | Route | Request/Result |
| --- | --- | --- |
| POST | `/api/products` | Base Product; creates DRAFT |
| POST | `/api/products/with-config` | Product plus all config collections; creates DRAFT |
| PATCH | `/api/products/:id` | Partial base Product |
| DELETE | `/api/products/:id` | Delete Product and cascaded config |
| PATCH | `/api/products/:id/config` | Replace selected config collections |
| POST/PATCH/DELETE | `/api/products/:id/{colors|materials|hotspots|tour-steps}[/:recordId]` | Nested collection CRUD |

Base Product request fields: `id` on create, `name`, optional nullable
`description`, safe relative `modelUrl`, optional nullable `defaultColorId` and
`defaultMaterialId`.

Nested records use vector arrays of exactly three finite numbers. Tour duration
must be positive. Roughness/metalness must be `0..1`. Colors accept hex values.

## Admin Product Lifecycle

All require Admin auth.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/admin/products` | All DRAFT/PUBLISHED/ARCHIVED products |
| GET | `/api/admin/products/:id/config` | Full editable config |
| PATCH | `/api/admin/products/:id/publish` | Validate complete config/READY MODEL, publish |
| PATCH | `/api/admin/products/:id/unpublish` | Return to DRAFT |
| PATCH | `/api/admin/products/:id/archive` | Archive and hide publicly |
| PATCH | `/api/admin/products/:id/model-asset` | Replace READY MODEL Asset reference |

## Environments

| Method | Route | Auth | Request/Response |
| --- | --- | --- | --- |
| GET | `/api/environments` | No | Public environments with resolved `hdrUrl` |
| GET | `/api/admin/environments` | Admin | All editable environments |
| GET | `/api/admin/environments/:id` | Admin | One editable environment |
| POST | `/api/admin/environments` | Admin | Create environment |
| PATCH | `/api/admin/environments/:id` | Admin | Partial update |
| DELETE | `/api/admin/environments/:id` | Admin | Delete non-default environment |
| PATCH | `/api/admin/environments/:id/hdr-asset` | Admin | Replace READY HDR Asset reference |

Create fields: `id`, `name`, safe relative `hdrKey`, non-negative ambient and
directional intensities, three-number `directionalPosition`, optional
`isDefault`. Default selection requires a READY HDR Asset.

## Public Showrooms V2

Only PUBLISHED showrooms appear in the public list. UNLISTED showrooms remain
available by direct ID. A valid `preview` token returns the stored working-copy
snapshot before the live-status access check.

| Method | Route | Response |
| --- | --- | --- |
| GET | `/api/showrooms` | PUBLISHED showroom summaries with resolved `thumbnailUrl` |
| GET | `/api/showrooms/:id` | Public live showroom, or exact working copy when `?preview=<token>` is valid |

Showroom responses include placements and per-placement `overrides`. Asset URLs,
including `thumbnailUrl` and placement `resolvedModelUrl`, are resolved through
the active storage provider.

## Admin Showrooms V2

All require Admin auth.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/admin/showrooms` | List/filter all showrooms |
| GET | `/api/admin/showrooms/:id` | Full live detail plus working-copy metadata/snapshot |
| POST | `/api/admin/showrooms` | Create DRAFT showroom |
| PATCH | `/api/admin/showrooms/:id` | Partial live metadata update |
| PUT | `/api/admin/showrooms/:id/snapshot` | Save a complete editor snapshot; updates live DRAFT or stored working copy |
| DELETE | `/api/admin/showrooms/:id` | Delete DRAFT or ARCHIVED showroom |
| POST | `/api/admin/showrooms/:id/clone` | Clone live showroom and placements into a new DRAFT |
| POST/PATCH/DELETE | `/api/admin/showrooms/:id/products[/:placementId]` | Placement CRUD |
| POST | `/api/admin/showrooms/:id/validate-publish` | Validate working copy when present, otherwise live snapshot |
| PATCH | `/api/admin/showrooms/:id/publish` | Publish DRAFT after backend validation, or relist UNLISTED |
| PATCH | `/api/admin/showrooms/:id/unpublish` | PUBLISHED to UNLISTED |
| PATCH | `/api/admin/showrooms/:id/relist` | UNLISTED to PUBLISHED |
| PATCH | `/api/admin/showrooms/:id/archive` | Archive showroom |
| PATCH | `/api/admin/showrooms/:id/restore` | ARCHIVED to DRAFT |
| POST | `/api/admin/showrooms/:id/draft` | Create working copy from PUBLISHED/UNLISTED live state |
| PATCH | `/api/admin/showrooms/:id/draft` | Merge supplied fields into working-copy snapshot |
| POST | `/api/admin/showrooms/:id/draft/publish` | Validate and transactionally replace live state, then delete working copy |
| DELETE | `/api/admin/showrooms/:id/draft` | Discard working copy |

Publish validation success:

```json
{ "valid": true, "issues": [] }
```

Invalid publish endpoints return `422`:

```json
{
  "message": "Publish validation failed",
  "details": {
    "issues": [
      {
        "code": "THUMBNAIL_NOT_READY",
        "path": "thumbnailAssetId",
        "message": "Thumbnail asset is PENDING (must be READY)"
      }
    ]
  }
}
```

Publish checks parse the complete snapshot again, including field shape,
room/space-type compatibility, spawn vectors, and placement transforms. They
also cover TEMPLATE/READY template model, optional READY IMAGE thumbnail,
Product existence/status/READY MODEL Asset, and environment/color/material
override references.

Saving a snapshot writes PostgreSQL only. Thumbnail binary upload is a separate
Asset direct-upload operation and must complete before its Asset ID is saved.

## Assets

All require Admin auth.

| Method | Route | Behavior |
| --- | --- |
| GET | `/api/admin/assets` | List/filter Asset records |
| GET | `/api/admin/assets/:id` | Asset details/references/public URL |
| POST | `/api/admin/assets` | Create `{key, kind}` record |
| PATCH | `/api/admin/assets/:id` | Partial `{key, kind}` update |
| POST | `/api/admin/assets/:id/validate` | Inspect and persist validation result |
| POST | `/api/admin/assets/validate-all` | Bounded validation batch |
| DELETE | `/api/admin/assets/:id` | Delete unreferenced record/object |

Kinds: `MODEL`, `HDR`, `IMAGE`, `OTHER`. Referenced assets cannot be deleted or
change incompatible key/kind.

## Direct Uploads

All require Admin auth. Direct upload is available only with the R2 provider.

| Method | Route | Request/Response |
| --- | --- | --- |
| GET | `/api/admin/uploads/capabilities` | Active provider and direct-upload support |
| POST | `/api/admin/uploads` | Reserve Asset; return presigned upload instructions |
| POST | `/api/admin/uploads/:assetId/complete` | Validate/promote and return terminal Asset |
| POST | `/api/admin/uploads/:assetId/cancel` | Cancel staged upload |

Create upload body:

```json
{
  "assetId": "optional-retry-id",
  "key": "products/example/models/model-v1.glb",
  "kind": "MODEL",
  "filename": "model.glb",
  "declaredSizeBytes": 123,
  "declaredContentType": "model/gltf-binary"
}
```

## Audit Events

All require Admin auth and are read-only.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/admin/audit-events` | Newest-first important Admin mutation history |

Supported filters: `action`, `targetType`, `targetId`, `success=true|false`,
`limit` (maximum 100), and `offset`. Responses contain sanitized `items` and
pagination metadata. See `docs/AUDIT_LOG.md` for coverage and limitations.

## Cloudflare Asset Worker

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/healthz` | Worker health |
| GET/HEAD | `/<safe-asset-key>` | Public R2 object, Range/cache/CORS enabled |
| OPTIONS | `/*` | CORS preflight |
| Any | `/uploads/*` | Always `404` |
| Write methods | `/*` | `405` |

