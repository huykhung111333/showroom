# React Three Fiber Review Skill

Use this for changes involving Three.js, React Three Fiber, Drei, cameras,
controls, GLB/HDR loading, V1/V2 scenes, editor transforms, viewer movement, or
thumbnail capture.

## Required Context

Read:

- `docs/02_ARCHITECTURE.md`
- `docs/03_CURRENT_STATE.md`
- `docs/04_ROADMAP.md`
- `docs/05_DECISIONS.md`

Relevant code areas:

- `frontend/src/app/`
- `frontend/src/components/`
- `frontend/src/showroom-v2/`
- `frontend/src/stores/`
- `frontend/tests/*roomGeometry*`
- `frontend/tests/*viewer*`

## Review Checklist

Scene correctness:

- Persisted data remains meters, Y-up, radians in API data, degrees only in UI.
- `instanceLabel` is used for V2 placements.
- Failed model/template loads render labeled placeholders or actionable errors.
- Public viewer starts from configured spawn position and direction.
- `UNLISTED` direct-link and preview-token behavior are not changed in the UI.

Controls:

- Orbit/TransformControls do not fight each other during drags.
- Locked placements cannot be transformed.
- Pointer lock exits cleanly before modal interactions.
- WASD state resets when movement is disabled.
- Camera bounds use shared helpers such as `getMovementBounds`.

Resource lifecycle:

- GLB clones do not duplicate immutable geometry/textures unnecessarily.
- Materials, Object URLs, listeners, frame loops, and temporary objects are
  cleaned up.
- `preserveDrawingBuffer` is false for normal V2 viewer renders and true only
  where capture requires it.
- Thumbnail capture restores editor camera and state after capture attempts.

Performance:

- Large assets show progress and failure states.
- Avoid unnecessary canvas remounts.
- Avoid per-frame state updates that trigger React renders.
- Keep Three/R3F/Drei chunk splitting intact.
- Check `npm run check:bundle` after dependency or import-shape changes.

Testing:

```powershell
cd frontend
npm run test:unit
npm run lint
npm run build
npm run test:e2e:ci
```

For interactive/canvas work, add or run Playwright where deterministic and note
manual browser QA that remains necessary.

## Output

Call out visual/runtime risks plainly. Static tests passing is not enough for a
3D interaction change; state what was or was not manually/browser verified.

