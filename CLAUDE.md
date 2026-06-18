# Showroom AI Bootstrap

Last consolidated: 2026-06-18.

This repository uses a compact source-of-truth context model. Do not look for
legacy `.claude/` prompts or historical task files; they were intentionally
merged into `docs/` and `skills/`.

## Start Here

Read these in order before non-trivial work:

1. `docs/01_PROJECT_CONTEXT.md`
2. `docs/02_ARCHITECTURE.md`
3. `docs/03_CURRENT_STATE.md`
4. The one task-relevant doc among:
   - `docs/04_ROADMAP.md`
   - `docs/05_DECISIONS.md`
   - `docs/06_DEPLOYMENT.md`
   - `docs/07_KNOWN_ISSUES.md`

Use the project-specific review skills when applicable:

- `skills/frontend-review.md`
- `skills/backend-review.md`
- `skills/r3f-review.md`
- `skills/deployment-review.md`
- `skills/security-review.md`

## Project

Showroom is a web-based 3D product showroom with three deployable units:

- `backend/`: Node.js ESM, Express 4, Prisma 7, PostgreSQL
- `frontend/`: React 19, Vite 8, React Three Fiber, Zustand
- `workers/asset-proxy/`: Cloudflare Worker for validated R2 asset reads

## Important Rules

- Do not change application code for documentation-only tasks.
- Do not commit secrets. Use placeholders such as `<REDACTED>`.
- Treat `docs/` as the source of truth; update it when architecture or
  deployment behavior changes.
- Do not reintroduce duplicate historical docs, task files, or generic agent
  prompts.
- Asset keys are safe relative paths, not public URLs.
- Non-test Admin auth is JWT Bearer token based. The legacy `x-admin-api-key`
  path is test-only.
- Keep legacy `Product.modelUrl` and `Environment.hdrUrl` columns until a fresh
  migration decision says otherwise.

## Local Commands

```powershell
# Full release gate
npm run release:verify

# Backend
cd backend
npm ci
npm run prisma:generate
npm test

# Frontend
cd frontend
npm ci
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

# Worker
cd workers/asset-proxy
npm ci
npm test
```

## Documentation Ownership

Only these project knowledge files should be used for bootstrapping:

```text
docs/
  01_PROJECT_CONTEXT.md
  02_ARCHITECTURE.md
  03_CURRENT_STATE.md
  04_ROADMAP.md
  05_DECISIONS.md
  06_DEPLOYMENT.md
  07_KNOWN_ISSUES.md

skills/
  frontend-review.md
  backend-review.md
  r3f-review.md
  deployment-review.md
  security-review.md
```

## agent-skills

This project uses [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills).
Skills live in `.claude/skills/`, agents in `.claude/agents/`, references in `.claude/references/`.

| Command | Purpose |
| --- | --- |
| `/spec` | Define requirements and generate `SPEC.md` |
| `/plan` | Break a spec into a `tasks/plan.md` + `tasks/todo.md` |
| `/build` | Implement the next pending task (TDD loop) |
| `/build auto` | Implement every task autonomously after one approval |
| `/test` | Write failing tests, implement, verify (TDD / Prove-It) |
| `/review` | Five-axis code review (correctness, readability, architecture, security, performance) |
| `/code-simplify` | Reduce complexity while keeping tests green |
| `/ship` | Pre-launch fan-out: code-reviewer + security-auditor + test-engineer → go/no-go |
| `/webperf` | Web performance audit (Lighthouse / DevTools deep mode or quick static scan) |