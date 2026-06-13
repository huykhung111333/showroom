# Showroom Asset Proxy

Cloudflare Worker that exposes validated production assets from the
`showroom-production-assets` R2 bucket.

Security behavior:

- allows only `GET`, `HEAD`, and CORS preflight requests
- blocks the private staging prefix `uploads/`
- never lists bucket contents
- rejects unsafe or malformed object paths
- exposes public read CORS headers for browser-based GLB/HDR loading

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

The Worker name must match the `name` in `wrangler.jsonc`.

After the first deployment, verify:

```text
GET  /healthz                  -> 200
GET  /uploads/test.glb        -> 404
PUT  /models/test.glb         -> 405
GET  /models/existing.glb     -> 200
HEAD /models/existing.glb     -> 200
```

The resulting `https://<worker-name>.<account>.workers.dev` URL becomes the
backend `R2_PUBLIC_BASE_URL`.
