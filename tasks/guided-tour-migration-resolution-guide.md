# Guided Tour Migration Resolution Guide

Phase 4 provides a preview-first CLI. It never changes a published snapshot;
apply writes only a product draft inside a transaction and runs normal publish
validation before committing.

## Preview

```powershell
cd backend
npm run tour:migration -- --environment local --product <PRODUCT_ID>
```

The output contains technical IDs, blocker codes, mapping, and counts. It does
not print titles, descriptions, media, asset URLs, or the complete snapshot.

## Resolve blocked products

Pass a JSON file no larger than 100 KB:

```json
{
  "steps": {
    "camera-only-step-id": {
      "action": "map_hotspot",
      "hotspotId": "existing-hotspot-id"
    },
    "obsolete-step-id": {
      "action": "discard"
    }
  },
  "hotspotReferences": {
    "hotspot-id:action": {
      "action": "clear_action"
    },
    "hotspot-id:visibility": {
      "action": "always_visible"
    }
  }
}
```

Allowed step actions:

- `map_hotspot`: map the step to an existing hotspot. The hotspot must already
  exist; place it in the Product Editor first.
- `discard`: explicitly remove the step from the migration working copy.
- `keep_legacy`: documents the decision but intentionally blocks apply.

Allowed reference actions:

- `clear_action`: replace `play_tour_step` with `show_panel` and clear its ID.
- `always_visible`: replace tour-step visibility with `always` and clear its ID.
- `keep_legacy`: intentionally blocks apply.

Preview the resolution before applying:

```powershell
npm run tour:migration -- --environment local --product <PRODUCT_ID> `
  --resolution-file <PATH_TO_RESOLUTIONS.json>
```

## Apply to draft

Apply requires the exact product ID twice:

```powershell
npm run tour:migration -- --environment local --product <PRODUCT_ID> `
  --resolution-file <PATH_TO_RESOLUTIONS.json> `
  --apply --confirm-product <PRODUCT_ID>
```

Staging additionally requires `--allow-remote-apply`. Production requires both
`--allow-remote-apply` and `--allow-production-write` after the backup/restore
gate in `tasks/guided-tour-migration-audit.md` has passed.

After apply, inspect the new draft in Product Editor, run preview, and use the
normal publish/review workflow. To roll back before publish, revert/discard the
draft. Already-published data and relational `TourStep` rows are untouched.
