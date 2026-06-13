# Admin Dashboard

Last audited: 2026-06-13

## Access

Routes under `/admin/*` prompt for a shared Admin API key, store it in browser
localStorage, and send it as `x-admin-api-key`. All backend Admin reads and
mutations require the key.

Key setup:

1. Open any `/admin/*` route.
2. If no key is stored, the app shows an Admin API Key screen.
3. Paste the backend `ADMIN_API_KEY` value.
4. The key is saved in browser `localStorage` for subsequent requests.

## Admin Routes

| Route | Purpose |
| --- | --- |
| `/admin` | Dashboard home |
| `/admin/products` | Product list |
| `/admin/products/new` | Create product |
| `/admin/products/:id/edit` | Edit product and config |
| `/admin/environments` | Environment list |
| `/admin/environments/new` | Create environment |
| `/admin/environments/:id/edit` | Edit environment |
| `/admin/assets` | Asset list |
| `/admin/assets/new` | Create asset record |
| `/admin/assets/upload` | Direct R2 upload |
| `/admin/assets/:id/edit` | Edit/validate asset |
| `/admin/audit-events` | Read-only important Admin mutation history |

## Asset Keys

Storage keys are relative paths, not full URLs — for example
`models/product.glb` or `hdr/dawn.hdr`. Do not paste public URLs into Admin
forms. For the local provider, files must be copied manually into
`backend/storage`; the local provider shows an unsupported-upload message for
direct upload. R2 uploads go directly from the browser to R2 and never pass
through backend memory or disk.

## Existing Features

| Area | Status |
| --- | --- |
| Products | List, create, edit base metadata, delete |
| Product config | Structured colors, materials, hotspots, tour steps; reorder; Advanced JSON |
| Product lifecycle | Publish, unpublish, archive; public-showroom link |
| Environments | List, create, edit, delete non-default, select default |
| Assets | List/filter, create, edit, inspect, validate one/all, delete unreferenced |
| Uploads | R2 direct upload with progress, cancel, retry, completion validation |
| Diagnostics | Backend request IDs, structured validation errors, and audit log |

CRUD status:

- Product base/config: complete for current schema.
- Nested Product config: complete for current schema.
- Environment: complete with default protections.
- Asset: complete for records and validation.
- Upload: complete for R2; intentionally unsupported for local provider.

## Important Rules

- New Products begin as DRAFT.
- Public APIs expose only PUBLISHED Products.
- Publish requires complete valid config and a READY MODEL Asset.
- Default Environment requires a READY HDR Asset.
- Referenced Assets cannot be deleted or change incompatible key/kind.
- Hotspot references and default variant IDs are protected/validated.
- Invalid Advanced JSON does not replace form state.

## Missing Features

- Real user authentication, roles, session expiry, and revocation.
- Rate limiting and account-level authorization.
- Visual hotspot placement and camera capture.
- Drag-and-drop ordering.
- Asset thumbnails, versions, optimization workflow, and provenance.
- Operational dashboard for health, storage usage, failed uploads, and publish
  history.

## Known Issues And Risks

- Shared Admin key in localStorage is appropriate only for a trusted staging
  group.
- The key is not a user identity; actions cannot be attributed.
- R2 upload availability depends on external CORS/token/lifecycle setup.
- Current large assets make preview and validation workflows slow.
- Admin smoke tests pass, but there are no visual regression tests.

## Future Improvements

1. Adopt secure HTTP-only sessions and role checks for publish/archive/delete.
2. Replace the shared actor label with individual operator identities.
3. Add rate limiting and security monitoring.
4. Add visual editing and asset optimization/versioning tools.
5. Add dashboard summaries for readiness, broken references, and storage.

