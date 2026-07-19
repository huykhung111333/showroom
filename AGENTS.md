# Repository guidance

Showroom is a 3D product-showroom web application with a React/Vite/React Three
Fiber frontend, an Express/Prisma/PostgreSQL backend, and a Cloudflare Worker
serving public assets from R2.

Before non-trivial work, read `README.md`, `docs/PROJECT.md`, and the relevant
section of `docs/OPERATIONS.md`, `docs/ROADMAP.md`, or `docs/DECISIONS.md`.
Treat code, schema, migrations, package scripts, and tests as stronger evidence
than historical Git content.

- Keep changes small and consistent with existing module patterns.
- Preserve unrelated worktree changes. Never commit secrets or public asset
  URLs where a safe relative asset key is expected.
- Production Admin auth is username/password with an httpOnly session cookie,
  CSRF, roles, and audit attribution. The API-key path is test-only.
- For Three.js/R3F, protect asset lifecycle, Object URL cleanup, demand-loop
  behavior, camera/control interaction, and loading/error states.
- For backend work, keep validation strict, errors sanitized, request IDs,
  authorization, audit, and storage contracts intact.
- Do not infer provider state from repository configuration. Production and
  staging operations require explicit verification and authorization.
- Discover verification commands from package scripts. Run targeted tests first
  and the root release gate for broad or release-bound changes.
- Update only the four canonical docs when a contract, current state, decision,
  deployment procedure, or remaining work changes. Do not add task diaries,
  duplicate specs, or dated audit snapshots to the repository.

