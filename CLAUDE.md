# Showroom — Claude Code Instructions

## Start Here

Read `docs/AI_ENTRYPOINT.md` before making any change. It defines the read
order, project summary, current priorities, and constraints.

Full operating rules (repository, docs, context, code, security) are in
`docs/AI_AGENT_RULES.md`.

## Project

Web-based 3D product showroom. Three deployable units:

- `backend/` — Node.js ESM, Express 4, Prisma 7, PostgreSQL
- `frontend/` — React 19, Vite 8, React Three Fiber, Zustand
- `workers/asset-proxy/` — Cloudflare Worker, R2 read proxy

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

# Full release gate
npm run release:verify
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
