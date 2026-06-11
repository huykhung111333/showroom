# Admin Dashboard

The project includes a minimal admin dashboard for metadata CRUD only.

Available routes:

- `/admin`
- `/admin/products`
- `/admin/products/new`
- `/admin/products/:id/edit`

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
- replace colors, materials, hotspots, and tour steps through validated JSON textareas
- delete product
- view draft, published, and archived status
- publish, unpublish, and archive products
- open the public showroom page for a product

Not included:

- file upload
- object storage integration
- real auth/session system
- advanced nested drag-and-drop editors

## Asset Keys

- `modelKey` is a relative storage key such as `models/product.glb`
- do not paste full public URLs into the admin form
- files still need to be copied manually into `backend/storage`

## Notes

- Admin reads use authenticated `/api/admin/products` endpoints.
- New products start as `DRAFT`. Only `PUBLISHED` products are visible through public product APIs.
- Publish is rejected until model, variants, hotspots, tour steps, defaults, and references are valid.
- Nested metadata is edited in JSON textareas in this phase so backend validation remains the final source of truth.
