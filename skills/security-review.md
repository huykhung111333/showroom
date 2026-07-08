# Security Review Skill

Use this for auth, authorization, uploads, asset delivery, secrets, CORS,
headers, rate limiting, audit logging, dependency changes, and any change that
touches trust boundaries.

## Required Context

Read:

- `docs/02_ARCHITECTURE.md`
- `docs/05_DECISIONS.md`
- `docs/06_DEPLOYMENT.md`
- `docs/07_KNOWN_ISSUES.md`

## Trust Boundaries

- Browser -> public API.
- Browser -> Admin API with session cookie and CSRF token.
- Browser -> R2 presigned upload URL.
- Backend -> PostgreSQL.
- Backend -> R2.
- Worker -> public R2 reads.
- Local automation -> staging/production smoke targets.

## Review Checklist

Authentication:

- Admin endpoints require a valid session cookie outside `NODE_ENV=test`.
- Unsafe Admin methods require CSRF for cookie-authenticated requests.
- Password hashes are bcrypt hashes, never plaintext.
- Login errors avoid username/password enumeration.
- Legacy `x-admin-api-key` remains test-only.

Authorization:

- Every `/api/admin/*` route is protected, including reads.
- Lifecycle and publish operations revalidate server-side.
- Asset delete/change operations reject referenced assets.
- Public routes expose only allowed statuses and preview-token cases.

Input and uploads:

- Zod schemas constrain strings, numbers, arrays, enum values, and unknown keys.
- Asset keys are safe relative paths only.
- Upload/public keys use the allowed prefixes: `public/`, `products/`, `hdr/`.
- Declared upload metadata is checked before signing and actual bytes/header are
  checked before READY.
- No user-supplied URL is fetched server-side unless explicitly allowlisted.

Secrets and logs:

- No secrets in code, docs, examples, logs, or committed env files.
- R2 credentials, session cookies, password hashes, and admin passwords are
  backend-only.
- Audit metadata sanitizer still redacts tokens, cookies, passwords, URLs,
  presigned values, and headers.

Browser/security headers:

- CORS origins are explicit for backend.
- Worker CORS is public-read only and permits safe read headers.
- Preview token responses keep `Referrer-Policy: no-referrer`.
- Session cookies must keep appropriate `SameSite`, `Secure`, `HttpOnly`, and
  CORS credentials behavior for the deployment topology.

Denial of service:

- API/Admin rate limits remain active outside tests.
- Upload size limits are enforced before signing.
- List endpoints are bounded.
- Worker never lists bucket contents.

Dependency/security hygiene:

```powershell
cd backend; npm audit
cd ../frontend; npm audit
cd ../workers/asset-proxy; npm audit
```

Report advisories with exploitability and whether they affect runtime,
dev-only, or transitive code.

## Severity

- Critical: remote exploitable auth bypass, secret exposure, data loss, or public
  write path.
- High: significant authenticated escalation, unsafe upload/read exposure, or
  production secret handling flaw.
- Medium: contained auth/session weakness, missing defense, or limited data
  exposure.
- Low: hardening or best-practice improvement.

## Output

For Critical/High findings, include an exploitation scenario and a concrete
fix. Do not recommend disabling security controls as a fix.
