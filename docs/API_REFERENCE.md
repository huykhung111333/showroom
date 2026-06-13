# API Reference

Last audited: 2026-06-13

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

