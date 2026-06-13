# AI Agent Rules

Operating rules for AI agents (Claude Code, Codex, GPT, Gemini, and others)
working in this repository.

---

## Repository Rules

- **Read `AI_ENTRYPOINT.md` first** before making any change.
- **Never scan the entire repository** unless explicitly asked. Use targeted
  file reads, grep, or the codegraph index.
- **Read only files relevant to the current task.** Do not load all docs or all
  source files as a warm-up.
- **Prefer modifying existing files** over creating new ones. New files require
  explicit justification.
- **Do not redesign architecture** unless explicitly asked. Propose changes via
  AI_DECISIONS.md entries; do not silently refactor.
- **Never commit secrets.** Use `<REDACTED>` for all credential placeholders.
- **Never store full URLs** in the database. Asset keys are relative paths.
- **Respect the legacy columns** (`modelUrl`, `hdrUrl`). Do not drop them or
  remove mirroring writes without an explicit migration decision.
- **Admin auth is a shared API key** for trusted staging. Do not implement
  workarounds that lower this bar or extend it to new surfaces.

---

## Documentation Rules

- **Update documentation when architecture changes.** The docs are the source
  of truth for AI continuity, not comments in code.
- **Record major decisions** in AI_DECISIONS.md with date, decision, reason,
  and impact. This includes storage, auth, schema, and deployment choices.
- **Keep AI_ENTRYPOINT.md current.** If priorities or constraints change,
  update that file immediately.
- **Keep AI_TODO.md current.** When completing items or discovering new
  blockers, update the file.
- **Do not duplicate content across documents.** If a fact is owned by one
  document, other documents should reference it.
- **Use references, not copies.** For example: "See DATABASE.md for the full
  schema" rather than repeating the schema.

---

## Context Efficiency Rules

- **Load the minimal document set.** For a frontend UI task, you likely need
  AI_PROJECT_CONTEXT, AI_ARCHITECTURE, and API_REFERENCE — not DEPLOYMENT or
  runbooks.
- **Avoid archive documents** unless the task is explicitly operational,
  release-related, or forensic.
- **Avoid PERFORMANCE_BASELINE.md** unless profiling or setting budget targets.
- **Avoid runbooks** (`runbook-*.md`) unless performing the specific operation
  they describe.
- **Avoid RELEASE_CHECKLIST.md, PRODUCTION_ROLLOUT.md** unless executing a
  release.
- **Do not re-read files** you have already read in the session. Trust your
  context window.

---

## Code Quality Rules

- **Keep CI green.** Do not merge changes that break `npm run release:verify`.
- **Validate at system boundaries only.** Trust Prisma, Zod, and internal
  service contracts. Only validate user input and external API responses.
- **Respect asset validation rules.** GLB requires the `glTF` magic header;
  HDR requires the Radiance/RGBE header. These are enforced server-side.
- **Respect lifecycle rules.** Products cannot publish without a READY MODEL
  Asset. Environments cannot be default without a READY HDR Asset.
- **Do not add instrumentation** for scenarios that cannot happen. Only add
  Sentry context for real failure boundaries.
- **Do not add backwards-compatibility shims** beyond the currently documented
  legacy-column rollout strategy. When that strategy completes, remove them.

---

## Security Rules

- **Never expose R2 credentials** through `VITE_*` environment variables.
- **Never expose `ADMIN_API_KEY`** through `VITE_*` environment variables.
- **Do not bypass Admin auth** for convenience in any non-test code path.
- **Sanitize audit metadata** before storage. The existing sanitizer in
  `backend/src/middleware/audit.js` must remain active.
- **Do not disable Sentry sensitive-field redaction.** `sendDefaultPii: false`
  must be preserved in `monitoring.js`.
- **Asset keys must be safe relative paths.** Reject traversal patterns,
  backslashes, full URLs, and empty path segments.
