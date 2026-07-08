# Frontend Review Skill

Use this when reviewing changes under `frontend/` that affect public routes,
Admin UI, shared UI components, API clients, Zustand stores, or CSS.

## Scope

- React 19 + Vite 8 SPA behavior.
- Public website and V1 showroom.
- Admin dashboard pages and shared `AdminCommon` patterns.
- Showroom V2 editor/viewer UI outside deep Three.js scene behavior.
- Frontend API clients and response validation.
- Accessibility, keyboard operation, responsive layout, and state management.

## Required Context

Read:

- `docs/01_PROJECT_CONTEXT.md`
- `docs/02_ARCHITECTURE.md`
- `docs/03_CURRENT_STATE.md`
- `docs/04_ROADMAP.md` when reviewing planned work

For auth/storage/deploy-facing changes, also read:

- `docs/06_DEPLOYMENT.md`
- `skills/security-review.md`

## Review Checklist

Correctness:

- Route behavior matches `AppRoot` conventions.
- Public API data is validated before it reaches render or Three.js state.
- Admin requests use credentialed session-cookie auth through existing API
  helpers and send CSRF on unsafe methods.
- Loading, empty, error, retry, and unauthorized states are explicit.
- Snapshot saves do not serialize local-only product IDs.
- Working-copy edits do not mutate live published/unlisted data before publish.

State:

- Zustand stores remain the source for shared UI/runtime state.
- State that is editor-session-only stays out of persisted snapshots.
- Undo/redo commands are bounded and do not record noisy intermediate states.
- Effects clean up listeners, Object URLs, timers, and in-flight work.

UI/UX:

- Controls are reachable by keyboard and expose accessible names.
- Icon-only controls have labels or tooltips.
- Confirmation dialogs use shared modal patterns, not native `window.confirm`.
- Long labels, product names, and status text do not overflow compact panels.
- Status is not communicated by color alone.
- Admin pages remain dense and operational, not marketing-style.

Performance:

- Heavy routes/components are lazy-loaded where already established.
- Large lists are filtered/paginated or measured before virtualizing.
- Expensive computations are memoized only when they remove real cost.
- Bundle changes respect `npm run check:bundle`.

Verification:

```powershell
cd frontend
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci
```

Use narrower tests when reviewing a small change, but call out any unrun gate.

## Output

Lead with findings ordered by severity. Include file and line references. If no
issues are found, state that clearly and mention remaining test gaps.
