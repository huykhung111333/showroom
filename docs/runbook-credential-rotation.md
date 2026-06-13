# Credential Rotation Runbook

Last audited: 2026-06-13

**Never commit actual secret values. Use `<REDACTED>` placeholders in all documentation.**

---

## Overview

The system uses three classes of credentials that require periodic rotation:

| Credential | Location | Impact if compromised |
|---|---|---|
| `ADMIN_API_KEY` | Render env var | All admin write operations (asset upload, delete, publish) |
| R2 Access Key pair | Cloudflare dashboard → R2 → API tokens | Read/write/delete access to all R2 bucket objects |
| `DATABASE_URL` (password) | Render env var / Render managed PostgreSQL | Full database read/write access |

**Rotate when:** suspected compromise, personnel offboarding, after an incident, or on a scheduled basis (quarterly minimum).

---

## 1. Rotate `ADMIN_API_KEY`

The Admin API key is a shared secret used by the frontend Admin UI and any automation scripts that call `/api/admin/*` endpoints.

### Steps

1. **Generate a new key** — use a cryptographically random value (≥ 32 characters):
   ```bash
   openssl rand -base64 32
   ```

2. **Update Render environment variable** — in the Render dashboard:
   - Go to your backend service → Environment
   - Update `ADMIN_API_KEY` to the new value
   - Do **not** restart yet

3. **Update the frontend Admin UI** — the Admin UI reads the key from `localStorage` at login. After the backend deploys with the new key, existing sessions will get 401 errors. Operators must re-enter the new key in the Admin login screen.

4. **Update any CI/CD secrets** — if GitHub Actions or other automation uses `ADMIN_API_KEY`, update the secret in the repository settings.

5. **Deploy the backend** — trigger a Render redeploy to pick up the new key.

6. **Verify** — call the health endpoint and one protected admin endpoint:
   ```bash
   curl -s https://showroom-api-gzdy.onrender.com/api/health
   # Expect: { "success": true }

   curl -s -H "x-admin-api-key: <NEW_KEY>" \
     https://showroom-api-gzdy.onrender.com/api/admin/assets | head -c 100
   # Expect: JSON array, not 401
   ```

7. **Revoke the old key** — once verified, the old key is already invalidated (only one key is active at a time).

---

## 2. Rotate R2 Access Key Pair

R2 tokens are scoped to a specific bucket. Use the narrowest permissions possible.

### Current minimum required permissions

| Permission | Reason |
|---|---|
| Object Read (`GetObject`, `HeadObject`, `ListObjects`) | Backend reads objects during validation |
| Object Write (`PutObject`, `CopyObject`) | Upload promotion workflow |
| Object Delete (`DeleteObject`) | Upload cleanup and asset delete |

**The token should NOT have:** bucket create/delete, CORS settings, lifecycle rule management, or cross-account access.

### Steps

1. **Create a new R2 API token** in the Cloudflare dashboard:
   - Account → R2 → Manage R2 API tokens
   - Click "Create API token"
   - Scope to bucket: `showroom-production-assets`
   - Permissions: Object Read + Object Write + Object Delete
   - Copy the new `Access Key ID` and `Secret Access Key`

2. **Verify the new token works** before updating production (optional but recommended):
   - Use `aws s3api head-object --bucket showroom-production-assets --key __healthcheck__ --endpoint-url https://<ACCOUNT_ID>.r2.cloudflarestorage.com` with the new credentials
   - Expect 404 (key doesn't exist) or 200 — not a credentials error

3. **Update Render environment variables:**
   - `R2_ACCESS_KEY_ID` → new key ID
   - `R2_SECRET_ACCESS_KEY` → new secret

4. **Deploy backend** — trigger a Render redeploy.

5. **Verify** — check `/api/health` storage status:
   ```bash
   curl -s https://showroom-api-gzdy.onrender.com/api/health
   # Expect: { "checks": { "storage": { "status": "ok", "provider": "r2" } } }
   ```

6. **Revoke the old token** in the Cloudflare dashboard.

7. **Verify Worker is unaffected** — the Worker uses the R2 bucket binding (not API token credentials), so it does not need to be updated when rotating API tokens.

---

## 3. Rotate Database Password

Render managed PostgreSQL allows password rotation from the Render dashboard.

### Steps

1. **Rotate in Render dashboard:**
   - Go to your PostgreSQL database → Info
   - Use "Generate new password" or update the password
   - Copy the new `DATABASE_URL`

2. **Update `DATABASE_URL` in the backend Render service** environment variables.

3. **Deploy the backend** — Prisma establishes a new connection pool on startup.

4. **Verify:**
   ```bash
   curl -s https://showroom-api-gzdy.onrender.com/api/health
   # Expect: { "checks": { "database": { "status": "ok" } } }
   ```

5. **Update local `.env`** files for developers if they use the same database (staging only — never share production DB with local dev).

---

## 4. Post-Rotation Verification Checklist

After rotating any credential, verify the following:

- [ ] `GET /api/health` → `{ "success": true }` with all checks "ok"
- [ ] `GET /api/products` → returns published products (no auth required)
- [ ] `GET /api/environments` → returns environments including default
- [ ] Admin login works with new key → navigate to `/admin/assets`
- [ ] Worker health check: `GET https://showroom-production-assets.huykhug98.workers.dev/healthz` → `{ "success": true }`
- [ ] Upload a test asset via Admin UI (optional — confirms R2 presigned upload path)
- [ ] Check Sentry/monitoring for unexpected 401/403/500 errors in the 10 minutes following deployment

---

## 5. Emergency Revocation

If a credential is suspected to be compromised **and the system must stay up**:

1. Generate new credential immediately (do not wait for verification)
2. Update Render environment variable
3. Deploy (Render deploy takes ~2 min on free tier — expect brief 401 window)
4. Revoke compromised credential in source system
5. Check audit logs / access logs for suspicious activity in the compromise window
6. Notify relevant stakeholders

**If the system can tolerate downtime:** take the backend offline in Render while rotating, then bring it back up. This eliminates the brief window where both old and new credentials could be active.
