# Audit Log

Last audited: 2026-06-14

## Purpose And Architecture

Important authenticated Admin mutations create append-only `AuditEvent` rows in
PostgreSQL. `backend/src/middleware/audit.js` contains an explicit route
allowlist and records the event after the HTTP response finishes. Audit insert
failure is logged with a safe generic message and does not change the mutation
response.

Each event contains:

- action, target type, target ID, timestamp, and success result
- the backend request ID
- actor `admin-api-key` (the shared key itself is never stored)
- small allowlisted metadata that is sanitized again before storage and output

The sanitizer redacts authorization, API-key, cookie, credential, password,
presigned URL, secret, stack, token, upload-key, and URL fields. It also limits
nesting, key count, and string length. Raw request bodies and headers are never
stored.

## Current Coverage

| Action | Mutation |
| --- | --- |
| `upload.create` | `POST /api/admin/uploads` |
| `upload.complete` | `POST /api/admin/uploads/:assetId/complete` |
| `upload.cancel` | `POST /api/admin/uploads/:assetId/cancel` |
| `asset.delete` | `DELETE /api/admin/assets/:id` |
| `asset.replace` | Product model and Environment HDR replacement endpoints |
| `product.publish` | `PATCH /api/admin/products/:id/publish` |
| `product.unpublish` | `PATCH /api/admin/products/:id/unpublish` |
| `product.archive` | `PATCH /api/admin/products/:id/archive` |
| `environment.default-change` | Create/update Environment with `isDefault: true` |
| `showroom.save` | Save complete live/working-copy snapshot |
| `showroom.working-copy.create` | Create working copy |
| `showroom.working-copy.discard` | Discard working copy |
| `showroom.publish` | First publish, including failed publish attempts |
| `showroom.publish-changes` | Publish a working copy |

There is no dedicated asset rollback endpoint. The current Admin rollback button
calls the same replacement endpoint with the previous Asset ID, so it is
recorded as `asset.replace`. CRUD edits, validation operations, public reads,
and read-only Admin requests are not audited by the current allowlist.

Read-only Showroom requests and publish-validation previews are not audited.
Lifecycle audit integration tests cover important success and failure results.

## Read API And Admin UI

Authenticated API:

```text
GET /api/admin/audit-events
```

Supported exact filters:

- `action`
- `targetType`
- `targetId`
- `success=true|false`
- `limit` (maximum 100)
- `offset`

Results are ordered newest first by timestamp and ID. The response contains
`items` and pagination metadata. The read-only Admin page is
`/admin/audit-events`.

## Operational Use

Use the Admin page to correlate an operator-visible failure with its request ID.
For incident investigation, filter by target ID or action and preserve the
relevant request IDs in the incident record.

Audit rows are part of PostgreSQL backups. Restoring an older database loses
events created after that backup. Application rollback should leave the
`AuditEvent` table intact; old application versions ignore it.

Current limitations:

- actor identity is the shared label `admin-api-key`, not an individual person
- writes happen after the response and are non-transactional by design
- there is no retention/archival job or tamper-evident external sink
- database administrators can modify audit rows
