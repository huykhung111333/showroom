# Plan: Showroom Stabilisation & Hardening

**Created:** 2026-06-15
**Branch:** codex/stabilise → main
**Spec:** SPEC.md §"Showroom Stabilisation & Hardening"
**Invariant:** All existing tests must stay green after each task.

---

## Dependency Graph

```
Task 1 (E2E gate)       — no deps; do first, unblocks release:verify
Task 2 (JWT scripts)    — no deps; parallel with Task 1
Task 3 (Worker allow)   — no deps; parallel with Tasks 1-2
Task 4 (token expiry)   — no deps; needs prisma migrate
Task 5 (perf/WebGL)     — no deps; frontend only
Task 6 (bundle gate)    — depends on Task 5 (need split chunks first)
```

Safe execution order: **1 → 2 → 3 → 4 → 5 → 6** (each standalone).

---

## Task 1 — Fix E2E stale selectors + DB isolation

**Why first:** `npm run release:verify` is red. Nothing can ship until this is green.

### Root causes

| Line | What test does | What UI renders | Fix |
|---|---|---|---|
| admin.smoke.spec.js:155 | `page.locator(".admin-status-ready")` | `<span class="admin-badge badge--ready">Ready</span>` | Use `.badge--ready` selector |
| admin.smoke.spec.js:89 | `page.once("dialog", d => d.accept())` | `<ConfirmDialog>` HTML `<dialog>` (no native event) | Click the "Delete" button inside the dialog |
| showroom.smoke.spec.js:313,316,320,323 | `toContainText("DRAFT")` / `"PUBLISHED"` / `"ARCHIVED"` | StatusBadge renders "Draft" / "Published" / "Archived" (title-case) | Update all four assertions |
| playwright.config.js:43 | `workers: env.CI ? 1 : undefined` | Local: Playwright defaults to ~5 workers sharing `showroom_e2e` DB | `workers: 1` always |

### Files to edit

**`frontend/tests/admin.smoke.spec.js`**

- Line 89-90: Replace
  ```js
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete Environment" }).click();
  ```
  With:
  ```js
  await page.getByRole("button", { name: "Delete Environment" }).click();
  await page.getByRole("button", { name: "Delete" }).click(); // ConfirmDialog confirm
  ```

- Line 154-155: Replace
  ```js
  await expect(page.locator(".admin-status-ready").first()).toBeVisible();
  ```
  With:
  ```js
  await expect(page.locator(".badge--ready").first()).toBeVisible();
  ```

- Line 158-159: Same test also uses `page.once("dialog", (dialog) => dialog.accept())` before the asset delete — replace with ConfirmDialog click pattern.

**`frontend/tests/showroom.smoke.spec.js`**

- Line 313: `"DRAFT"` → `"Draft"`
- Line 316: `"PUBLISHED"` → `"Published"`
- Line 320: `"DRAFT"` → `"Draft"`
- Line 323: `"ARCHIVED"` → `"Archived"`

**`frontend/playwright.config.js`**

- Line 43: `workers: env.CI ? 1 : undefined` → `workers: 1`

### Acceptance criteria

- `cd frontend && npx playwright test --project=chromium` — 0 failures
- `npm run release:verify` — exits 0

---

## Task 2 — JWT login helper for all automation scripts

### New file: `scripts/lib/adminClient.js`

```
export function createAdminClient({ apiBase, username, password })
  → { adminFetch(path, options?) }
```

- Calls `POST /api/admin/auth` on first request; caches token in-process
- On 401: fetches a fresh token once, retries the original request
- Throws with a clear message if login fails
- Never logs the token or password

### Files to update

| File | Current pattern | New pattern |
|---|---|---|
| `scripts/smoke-write.js` | `headers: { "x-admin-api-key": ADMIN_API_KEY }` | Use `createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD }).adminFetch` |
| `scripts/smoke-read.js` | `get(url, { "x-admin-api-key": ADMIN_API_KEY })` | Same `adminClient.adminFetch` |
| `backend/scripts/importR2Products.js` | `headers: { "Content-Type": ..., "x-admin-api-key": adminKey }` | Same pattern |
| `backend/scripts/verifyR2Assets.js` | `adminHeaders = { "x-admin-api-key": ADMIN_API_KEY }` | Same pattern |

### Env vars

Scripts read `ADMIN_USERNAME` + `ADMIN_PASSWORD` (already present in playwright.config.js
webServer env block). Remove checks for `ADMIN_API_KEY` from script startup guards.

### Acceptance criteria

- Scripts run to completion when `ADMIN_API_KEY` is unset and `NODE_ENV=production`
- A 401 mid-run (simulated by clearing cache) triggers one re-login, not a crash
- `cd backend && npm test` — 139 pass (integration suite unaffected)

---

## Task 3 — Worker allowlist + upload prefix validation

### `workers/asset-proxy/src/index.js`

Replace denylist with allowlist at top of file:

```js
// Before
const PRIVATE_PREFIXES = ["uploads", "private", "temp", "backups", "showroom-assets/private"];
function isPrivateKey(key) { ... }

// After
const ALLOWED_PREFIXES = ["public/", "products/", "hdr/"];
function isAllowedKey(key) {
  return ALLOWED_PREFIXES.some((p) => key.startsWith(p));
}
```

In `handleRequest`, replace:
```js
if (isPrivateKey(key)) {
  return jsonResponse({ message: "Not found" }, 404);
}
```
With:
```js
if (!isAllowedKey(key)) {
  return jsonResponse({ message: "Not found" }, 404);
}
```

### `backend/src/validation/uploadSchemas.js`

After `safeStorageKeySchema` (imported from `productSchemas.js`), add a refinement
to `uploadCreateSchema.shape.key`:

```js
const UPLOAD_ALLOWED_PREFIXES = ["public/", "products/", "hdr/"];
// Add to uploadCreateSchema:
key: safeStorageKeySchema.refine(
  (k) => UPLOAD_ALLOWED_PREFIXES.some((p) => k.startsWith(p)),
  { message: "Key must start with an allowed prefix (public/, products/, hdr/)" }
),
```

### Worker tests

Add to `workers/asset-proxy/src/index.test.js`:
- GET `internal/config.json` → 404
- GET `temp/file.bin` → 404
- GET `products/chair/model-v1.glb` → falls through to R2 lookup (not policy 404)
- GET `hdr/studio.hdr` → falls through to R2 lookup
- GET `public/logo.png` → falls through to R2 lookup

### Acceptance criteria

- `cd workers/asset-proxy && npm test` — all tests pass (12 existing + new boundary tests)
- `cd backend && npm test` — 139 pass; upload with `internal/x.bin` key → 400 validation error

---

## Task 4 — Preview token expiry + rotation

### `backend/prisma/schema.prisma`

Add to `ShowroomDraft`:
```prisma
previewTokenExpiresAt DateTime?
```

Run: `cd backend && npx prisma migrate dev --name add_preview_token_expiry`

Migration must also backfill: `UPDATE "ShowroomDraft" SET "previewTokenExpiresAt" = NOW() + INTERVAL '7 days'`

### `backend/src/routes/showroomRoutes.js`

In the preview block (line 56-63), add expiry guard:
```js
if (draft) {
  if (draft.previewTokenExpiresAt && draft.previewTokenExpiresAt < new Date()) {
    throw new ApiError(410, "Preview link expired");
  }
  const snapshotShowroom = { ...showroom, ...draft.snapshot, id };
  return res.json(serializeShowroom(snapshotShowroom, req));
}
```

Add response header: `res.set("Referrer-Policy", "no-referrer")` before returning preview.

### Token creation / rotation

Find where `ShowroomDraft` is created (search `showroomDraft.upsert` or `create`) and
set `previewTokenExpiresAt` there:
```js
previewTokenExpiresAt: new Date(Date.now() + (Number(process.env.PREVIEW_TOKEN_TTL_DAYS ?? 7) * 86_400_000))
```

Add route `POST /api/admin/showrooms/:id/draft/rotate-token` that:
1. Generates a new `previewToken` (cuid)
2. Resets `previewTokenExpiresAt` to now + TTL
3. Returns `{ previewToken, expiresAt }`

### Integration tests

Add to the showroom draft test file:
- Valid token within TTL → 200 with draft snapshot
- Expired token (set `previewTokenExpiresAt` to past) → 410
- Rotated token → old token 410, new token 200

### Acceptance criteria

- `cd backend && npm test` — 139 + new tests pass
- Expired token returns HTTP 410
- `Referrer-Policy: no-referrer` header present on preview responses
- Migration runs cleanly: `prisma migrate deploy`

---

## Task 5 — preserveDrawingBuffer opt-in + chunk split

### `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`

Line 408 — change:
```jsx
gl={{ antialias: true, preserveDrawingBuffer: true }}
```
To:
```jsx
gl={{ antialias: true, preserveDrawingBuffer: props.preserveDrawingBuffer ?? false }}
```

Find all callers of `ShowroomV2Viewer` and check if any pass `preserveDrawingBuffer={true}`
for thumbnail capture. If thumbnail capture code exists, it keeps the prop; otherwise
just remove the prop from `<Canvas>` (R3F default is already `false`).

### `frontend/vite.config.js`

Add manual chunk split:
```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { watch: { ignored: ['**/public/hdr/**'] } },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'three-vendor': ['three', '@react-three/fiber', '@react-three/drei'],
          'react-vendor': ['react', 'react-dom'],
        },
      },
    },
  },
})
```

### Acceptance criteria

- `cd frontend && npm run build` — succeeds
- `cd frontend && npm run lint` — 0 errors
- No individual `.js` chunk in `dist/assets/` exceeds 500 KB gzip
- Viewer renders correctly (manual test or existing E2E)

---

## Task 6 — CI chunk-size gate

### New file: `scripts/check-bundle-size.js`

```js
// Node ESM script — reads dist/assets/*.js, gzips each, fails if any > 512_000 bytes
import { createReadStream } from "node:fs";
import { createGzip } from "node:zlib";
import { glob } from "node:fs/promises"; // or use fast-glob
// ...
```

### `package.json` (frontend)

Add:
```json
"check:bundle": "node ../scripts/check-bundle-size.js dist/assets"
```

### Root `package.json` (release:verify chain)

Add `check:bundle` after `npm run build --workspace=frontend`:
```json
"release:verify": "... && npm run build -w frontend && npm run check:bundle -w frontend && ..."
```

### Acceptance criteria

- After Task 5 chunk split: `npm run check:bundle` exits 0
- Artificially large chunk → script exits non-zero and prints which file exceeded limit
- `npm run release:verify` includes the bundle check

---

## Phase Checkpoint

After all 6 tasks:

```powershell
# Backend
cd backend && npm test              # 139+ tests pass

# Frontend unit
cd frontend && npm run lint         # 0 errors
cd frontend && npm run build        # succeeds, chunk report printed
cd frontend && npm run check:bundle # exits 0

# Worker
cd workers/asset-proxy && npm test  # 12+ tests pass

# Full gate
npm run release:verify              # exits 0
```
