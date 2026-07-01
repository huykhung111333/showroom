# Showroom Asset Proxy

Cloudflare Worker that exposes validated production assets from the
`showroom-production-assets` R2 bucket.

Security behavior:

- allows only `GET`, `HEAD`, and CORS preflight requests
- serves only explicit public prefixes: `public/`, `images/`, `products/`, `hdr/`, `environments/`, and `models/`
- rejects unsafe or malformed object paths
- never lists bucket contents
- exposes public read CORS headers for browser-based GLB/HDR loading
- supports Range requests for large assets

## Local Commands

```powershell
npm install
npm test
npm run dev
```

## Cloudflare Git Integration

Use these settings when importing the repository:

- Worker name: `showroom-production-assets`
- Production branch: `main`
- Root directory: `/workers/asset-proxy`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`
- Build watch path: `workers/asset-proxy/**`

After deployment, verify:

```text
GET  /healthz                     -> 200
GET  /internal/config.json        -> 404
GET  /uploads/test.glb            -> 404
PUT  /products/test/model.glb     -> 405
GET  /products/<existing-key>.glb -> 200
HEAD /products/<existing-key>.glb -> 200
```

The resulting `https://<worker-name>.<account>.workers.dev` URL becomes the
backend `R2_PUBLIC_BASE_URL`.
