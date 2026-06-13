# Monitoring & Alerting Runbook

Last audited: 2026-06-13

---

## Overview

The system has three deployable units that should be monitored independently:

| Unit | Health endpoint | Current host |
|---|---|---|
| Backend API | `GET /api/health` | Render — `https://showroom-api-gzdy.onrender.com` |
| Asset Worker | `GET /healthz` | Cloudflare — `showroom-production-assets.huykhug98.workers.dev` |
| Frontend | Load `/` and check HTTP 200 | Vercel — `https://showroom-rho-inky.vercel.app/` |

---

## 1. Health Endpoints

### Backend `/api/health`

Returns `200` when healthy, `503` when any dependency is unavailable.

```json
{
  "success": true,
  "message": "Backend ready",
  "checks": {
    "api":      { "status": "ok" },
    "database": { "status": "ok", "responseTimeMs": 3 },
    "storage":  { "status": "ok", "provider": "r2", "responseTimeMs": 45 }
  },
  "responseTimeMs": 52
}
```

Alert if:
- Response status is not 200
- `checks.database.status` is not "ok"
- `checks.storage.status` is not "ok"
- `responseTimeMs` exceeds 5000ms consistently

### Worker `/healthz`

Returns `200 { "success": true, "service": "showroom-asset-proxy" }` if the Worker is running.

Note: the Worker does not check R2 bucket access in `/healthz` — it only confirms the Worker script is executing. If R2 is unreachable, asset requests will return 404, not a Worker error.

---

## 2. Configuring Alerts

### Render (Backend Service)

Render sends alerts for service crashes, deploy failures, and health check failures.

**Setup:**
1. Render dashboard → your backend service → Settings → Health & Alerts
2. Set Health Check Path: `/api/health`
3. Configure notification recipients (email, Slack webhook)
4. Enable alerts for: service restart, deploy failure, health check failure

**Render-native monitoring limitations:** Render does not alert on elevated 5xx rates or response time degradation — use an external uptime monitor for those.

### External Uptime Monitor (recommended)

Use an uptime monitoring service (e.g. Better Uptime, UptimeRobot, Checkly, or Grafana Cloud synthetic monitoring) to call `/api/health` every 1–5 minutes from outside Render.

Recommended alert thresholds:

| Check | Trigger alert after |
|---|---|
| Backend 503 | 2 consecutive failures (2–10 min) |
| Backend response > 5s | 3 consecutive slow responses |
| Worker 5xx | 1 failure |
| Frontend load fails | 2 consecutive failures |
| Failed migration/release gate | 1 failure; block release |
| Failed scheduled smoke test | 1 failure; notify release owner |

**Configure alerts to go to:** PagerDuty, Slack `#showroom-ops`, or email on-call.

### Sentry (Backend + Frontend)

The backend and frontend both support Sentry. Enable it by setting `SENTRY_DSN` (backend) and `VITE_SENTRY_DSN` (frontend) in Render/Vercel environment variables.

**Alert rules to configure in Sentry:**

| Rule | Threshold | Action |
|---|---|---|
| Backend 5xx errors | > 5 events in 5 minutes | Page on-call |
| Backend unhandled exception | Any | Notify ops channel |
| Frontend unhandled exception | > 10 events in 10 minutes | Notify ops channel |
| Issue regression (resolved → re-opened) | Any | Notify assignee |

**Important:** The backend already redacts sensitive request headers and data before sending to Sentry (`authorization`, `x-admin-api-key`, `password`, `secret`, `token`). Do not disable this sanitization (`sendDefaultPii: false` in `monitoring.js`).

### Cloudflare Workers Analytics

In the Cloudflare dashboard → Workers → your worker → Analytics:
- Monitor request rate, error rate (4xx/5xx), and CPU time
- Alert if error rate exceeds 5% over a 5-minute window
- Set up a Cloudflare notification (Account → Notifications → Create Notification → Workers)

---

## 3. Key Failure Scenarios

### Backend unavailable (Render crash / deploy failure)

**Symptoms:** `/api/health` returns non-200 or times out; frontend shows empty products list; Admin UI inaccessible.

**Response:**
1. Check Render dashboard → service logs for crash reason
2. Check for recent deployments — roll back if a bad deploy caused it
3. If database is the issue, see `docs/runbook-backup-restore.md`
4. If R2 / storage is the issue, see `docs/runbook-credential-rotation.md` for token rotation

### Database unavailable

**Symptoms:** `/api/health` → `{ "checks": { "database": { "status": "error" } } }`

**Response:**
1. Check Render PostgreSQL dashboard — is the database instance running?
2. Check `DATABASE_URL` is still valid (credentials may have expired)
3. Check for connection pool exhaustion in backend logs
4. If the database is corrupted, follow the production restore procedure in `docs/runbook-backup-restore.md`

### R2 / Storage unavailable

**Symptoms:** `/api/health` → `{ "checks": { "storage": { "status": "error" } } }`; asset uploads fail; asset validation fails.

**Response:**
1. Check Cloudflare Status page for R2 incidents
2. Verify R2 token is not expired — rotate if needed (see `docs/runbook-credential-rotation.md`)
3. If the token was revoked by mistake, create a new token immediately
4. Note: existing READY assets remain readable via the Worker even if the backend cannot reach R2 (different auth path)

### Worker failure

**Symptoms:** 3D models and HDR files fail to load in the showroom; `GET /healthz` returns non-200.

**Response:**
1. Check Cloudflare Workers dashboard for errors
2. Check if R2 bucket binding is still valid
3. Redeploy the Worker: `cd workers/asset-proxy && npm run deploy`

### Elevated 5xx errors

**Symptoms:** Sentry alert or uptime monitor shows spike in 500 errors.

**Response:**
1. Check backend logs on Render for stack traces
2. Identify the failing route (Sentry includes request path/method)
3. If data corruption, check Asset validation state: `GET /api/admin/assets?status=INVALID` or `POST /api/admin/assets/validate-all`
4. Roll back the backend deployment if a code change caused it

---

## 4. Scheduled Health Check (CI)

The GitHub Actions CI (`ci.yml`) currently runs full tests on push and PR. A read-only smoke test that validates production health can be added as a scheduled workflow.

**To add a daily production health check:**

Create `.github/workflows/health-check.yml`:

```yaml
name: Production Health Check

on:
  schedule:
    - cron: '0 6 * * *'   # 06:00 UTC daily
  workflow_dispatch:        # allow manual trigger

jobs:
  health:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Check backend health
        run: |
          STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
            https://showroom-api-gzdy.onrender.com/api/health)
          if [ "$STATUS" != "200" ]; then
            echo "Backend health check failed: HTTP $STATUS"
            exit 1
          fi
          echo "Backend healthy: HTTP $STATUS"

      - name: Check Worker health
        run: |
          STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
            https://showroom-production-assets.huykhug98.workers.dev/healthz)
          if [ "$STATUS" != "200" ]; then
            echo "Worker health check failed: HTTP $STATUS"
            exit 1
          fi
          echo "Worker healthy: HTTP $STATUS"
```

**Note:** This is a minimal check only. The full read-only smoke test (Phase 2) validates product counts, asset readability, and Worker private-prefix blocking.

---

## 5. Incident Response Summary

| Severity | Definition | Response time | Escalation |
|---|---|---|---|
| P1 | Frontend completely down or all products unavailable | 15 min | Wake on-call immediately |
| P2 | Backend API down, Admin UI inaccessible | 30 min | Notify on-call |
| P3 | Single asset broken, non-critical feature degraded | 4 hours | Next business day |
| P4 | Cosmetic issue, non-blocking | Next sprint | Track in backlog |

For P1/P2: update a status page or Slack `#showroom-ops` with status, impact, and ETA every 30 minutes until resolved.

## Release Observation Checklist

- Render logs: confirm migration/startup success, request IDs on errors, and no
  credential values.
- Sentry: confirm release/environment tags, alert routing, and sensitive-field
  filtering.
- Cloudflare Worker logs/analytics: confirm health, Range reads, error rate, and
  blocked private prefixes.
- GitHub Actions: alert on failed release gate, scheduled health check, or
  staging smoke workflow.
