# Admin Dashboard

The admin dashboard provides structured product content editing and environment
management while keeping the backend as the final validation authority.

Available routes:

- `/admin`
- `/admin/products`
- `/admin/products/new`
- `/admin/products/:id/edit`
- `/admin/environments`
- `/admin/environments/new`
- `/admin/environments/:id/edit`
- `/admin/assets`
- `/admin/assets/new`
- `/admin/assets/upload`
- `/admin/assets/:id/edit`

## Admin API Key

- Open any admin route.
- If no key is stored yet, the app shows an Admin API Key screen.
- Paste the backend `ADMIN_API_KEY`.
- The key is stored in browser `localStorage`.
- Mutation requests send the key through the `x-admin-api-key` header.

## Current Scope

Supported:

- product list
- create product with metadata
- edit product base metadata
- edit colors, materials, hotspots, and tour steps through structured editors
- reorder records with move up/down actions
- use Advanced JSON per collection when raw editing is needed
- manage environment metadata, HDR asset keys, lighting, and the default environment
- inspect and validate Asset records
- direct upload with progress, cancel, retry, and completion validation when supported
- select MODEL assets for Products and HDR assets for Environments
- delete product
- view draft, published, and archived status
- publish, unpublish, and archive products
- open the public showroom page for a product

Advanced JSON is applied only after parsing and collection validation succeeds.
Invalid JSON never replaces the structured form state.

Reference rules:

- default color/material IDs must reference existing records
- hotspot deletion is blocked while a tour step references it
- tour step hotspot references use a dropdown and may be empty
- tour step order is normalized after every reorder
- the default environment cannot be deleted or unset until another environment
  is made default
- Products can publish only when their MODEL asset is READY
- environments can become default only when their HDR asset is READY
- referenced assets cannot be deleted or have their key/kind changed

Not included:

- real auth/session system
- drag-and-drop ordering
- visual hotspot placement or camera capture

## Asset Keys

- `modelKey` is a relative storage key such as `models/product.glb`
- `hdrKey` is a relative storage key such as `hdr/dawn.hdr`
- do not paste full public URLs into the admin form
- files still need to be copied manually into `backend/storage`
- the local provider shows an unsupported-upload message; R2 uploads go directly
  from the browser to R2 and never pass through backend memory or disk

## Notes

- Admin reads use authenticated `/api/admin/products` endpoints.
- New products start as `DRAFT`. Only `PUBLISHED` products are visible through public product APIs.
- Publish is rejected until model, variants, hotspots, tour steps, defaults, and references are valid.
- Admin environment responses include both `hdrKey` for editing and `hdrUrl`
  for preview/diagnostics. Public environment responses expose only `hdrUrl`.
