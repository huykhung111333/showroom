# R2 Production Setup

This document covers everything needed to switch from local file storage to
Cloudflare R2 in production.

---

## Overview

The showroom uses an interchangeable storage provider:

- **local** — files stored in `backend/storage/` (default in development)
- **r2** — files stored in a Cloudflare R2 bucket, served via a Worker proxy

Set `STORAGE_PROVIDER=r2` in production (or staging) to activate R2.

The `backend/scripts/verifyR2Pilot.js` script runs 7 end-to-end checks
before you flip the switch.

---

## Required Environment Variables

Add these to your production `backend/.env` (or hosting platform secrets):

```env
STORAGE_PROVIDER=r2

# Cloudflare R2
R2_ACCOUNT_ID=<your-cloudflare-account-id>
R2_BUCKET_NAME=<your-bucket-name>
R2_ACCESS_KEY_ID=<r2-api-token-access-key-id>
R2_SECRET_ACCESS_KEY=<r2-api-token-secret-access-key>

# Public read URL (your deployed Worker)
R2_PUBLIC_BASE_URL=https://<worker-subdomain>.workers.dev
```

### How to generate R2 API tokens

1. Cloudflare Dashboard → R2 → **Manage R2 API Tokens**
2. Create a token with **Object Read & Write** permissions scoped to your bucket
3. Copy the **Access Key ID** and **Secret Access Key** — they only show once

---

## R2 Bucket CORS Configuration

The Worker serves public reads; CORS must be configured on the **Worker**
(or on the bucket if you serve directly without a Worker).

### Worker-level CORS (recommended)

Add response headers in your Worker's `fetch` handler:

```js
// In workers/asset-proxy/src/index.js (or equivalent)
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range",
  "Access-Control-Max-Age": "86400",
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const object = await env.R2_BUCKET.get(url.pathname.slice(1));
    if (!object) return new Response("Not Found", { status: 404 });
    return new Response(object.body, {
      headers: { ...CORS_HEADERS, "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream" },
    });
  },
};
```

### Bucket-level CORS (alternative)

If you serve from R2 directly (no Worker), add this CORS policy in the
Cloudflare Dashboard → R2 → \<bucket\> → **Settings** → **CORS Policy**:

```json
[
  {
    "AllowedOrigins": ["https://your-production-domain.com", "http://localhost:5173"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Range"],
    "ExposeHeaders": ["ETag", "Content-Length"],
    "MaxAgeSeconds": 86400
  }
]
```

---

## R2 Lifecycle Rule — Incomplete Upload Cleanup

Staged uploads (under `uploads/` prefix) that were never completed should be
cleaned up automatically. Set a lifecycle rule in the Cloudflare Dashboard:

1. R2 → \<bucket\> → **Settings** → **Object lifecycle rules** → **Add rule**
2. Name: `expire-incomplete-uploads`
3. Prefix: `uploads/`
4. Action: **Expire current version of object** after **1 day**

This prevents stale upload objects from accumulating and incurring storage costs.

---

## Worker Binding Setup

Your Worker needs an R2 bucket binding to serve objects. In `wrangler.toml`:

```toml
name = "asset-proxy"
main = "src/index.js"
compatibility_date = "2024-01-01"

[[r2_buckets]]
binding = "R2_BUCKET"
bucket_name = "<your-bucket-name>"
```

To deploy or update the Worker:

```sh
cd workers/asset-proxy
wrangler deploy
```

---

## Pre-flight Checklist

Run these steps before switching `STORAGE_PROVIDER=r2` in production:

- [ ] R2 bucket created in Cloudflare Dashboard
- [ ] R2 API token generated with Object Read & Write scope
- [ ] `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` set in `.env`
- [ ] Worker deployed with `R2_BUCKET` binding pointing to the bucket
- [ ] `R2_PUBLIC_BASE_URL` set to the deployed Worker URL
- [ ] CORS configured on Worker (or bucket) — allows your production origin
- [ ] Lifecycle rule set for `uploads/` prefix (1-day expiry)
- [ ] **Run verification script:** `STORAGE_PROVIDER=r2 node scripts/verifyR2Pilot.js` → all 7 checks pass
- [ ] Existing assets migrated from local storage to R2 (if applicable)
- [ ] Smoke test: upload a new asset via admin → verify it appears in the viewer

---

## Migrating Existing Assets

If you have existing assets in `backend/storage/` that need to be in R2:

```sh
# Install rclone (https://rclone.org) or use aws CLI with R2 endpoint
aws s3 sync backend/storage/ s3://<bucket-name>/ \
  --endpoint-url https://<account-id>.r2.cloudflarestorage.com \
  --no-verify-ssl
```

After migration, update `asset.key` in the DB if paths changed (they shouldn't
if you preserve the same directory structure).

---

## Rollback Instructions

If R2 is causing production issues, revert by:

1. In your hosting platform, change `STORAGE_PROVIDER` back to `local` (or remove it)
2. Redeploy the backend
3. The backend immediately serves from `backend/storage/` again
4. Assets uploaded while R2 was active will not be visible until either:
   - R2 is re-enabled, OR
   - Those objects are downloaded from R2 and placed in `backend/storage/`

> Keep local storage intact until R2 has been running stably for at least 1 week.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| 401 on upload | API token lacks write permission | Regenerate with Object Read & Write |
| 403 on public GET | Worker not deployed / binding wrong | Check `wrangler.toml` binding name |
| CORS error in browser | Worker not setting CORS headers | Add `Access-Control-Allow-Origin` to Worker response |
| `NoSuchBucket` | `R2_BUCKET_NAME` wrong or bucket in different account | Verify account ID and bucket name |
| `verifyR2Pilot.js` check 4 fails (Worker read) | Worker URL wrong | Check `R2_PUBLIC_BASE_URL` matches deployed Worker URL |
