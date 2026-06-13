# Showroom — Claude Code Instructions

## Project

Web-based 3D product showroom. Three deployable units:

- `backend/` — Node.js ESM, Express 4, Prisma 7, PostgreSQL
- `frontend/` — React 19, Vite 8, React Three Fiber, Zustand
- `workers/asset-proxy/` — Cloudflare Worker, R2 read proxy

See `docs/AI_ENTRYPOINT.md` first — it defines the read order, project summary,
current priorities, and constraints. For full context see the docs listed there.

## Key Rules

- Never commit secrets. Use `<REDACTED>` placeholders.
- Asset keys are relative paths (e.g. `models/product.glb`). Never store full URLs in the database.
- Published Products require a READY MODEL Asset. Default Environments require a READY HDR Asset.
- Keep legacy `modelUrl` / `hdrUrl` columns until production confirms full Asset-relation coverage.
- Admin auth is a shared API key — suitable for trusted staging only, not broad production.

## Local Dev Commands

```powershell
# Backend
cd backend && npm ci && npm run prisma:generate && npm test

# Frontend
cd frontend && npm ci && npm run lint && npm run build

# Worker
cd workers/asset-proxy && npm ci && npm test

# E2E (smoke only, requires running backend+frontend)
cd frontend && npm run test:e2e:ci
```

## agent-skills

This project uses [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills).
Skills live in `.claude/skills/`, agents in `.claude/agents/`, references in `.claude/references/`.

### Available Commands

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

### Development Lifecycle

```
/spec   → define what to build
/plan   → decompose into tasks
/build  → implement task by task (TDD)
/test   → verify behavior and regressions
/review → quality gate
/ship   → final pre-launch check
```
