# Codex + Claude Code Loop

This local workflow uses Codex for read-only planning and review, with Claude
Code as the only agent allowed to edit the repository. It is for scoped local
engineering work, not deployment automation and not a replacement for human
approval.

```text
Codex plan -> Claude Code implementation -> quality gate -> Codex review
                                                    ^              |
                                                    |---- FAIL -----|
```

The loop stops when the quality gate succeeds and Codex returns `PASS`, or when
it reaches the configured iteration limit. `BLOCKED`, a failing quality gate at
the limit, or repeated review failures are surfaced to the operator instead of
being retried indefinitely.

## Prerequisites

- `codex` and `claude` are installed and authenticated.
- Work from a clean, dedicated Git branch or worktree. The script refuses a
  dirty worktree by default so the review is not polluted by unrelated changes.
- Dependencies and local test services required by the chosen quality gate are
  available. The default gate is the repository's `npm run release:verify`.

Create a dedicated worktree when starting a task:

```powershell
git worktree add ..\showroom-agent-loop -b chore\agent-loop-task
Set-Location ..\showroom-agent-loop
```

## Run

Pass a concise task directly:

```powershell
.\scripts\agent-loop.ps1 `
  -Task "Add a focused backend validation rule for <requirement>." `
  -MaxIterations 3
```

Or place a fuller request in a local Markdown file and pass `-TaskFile`:

```powershell
.\scripts\agent-loop.ps1 -TaskFile .\tasks\my-task.md -MaxIterations 3
```

For a cheaper, narrower verification command, explicitly choose it rather than
changing the script default:

```powershell
.\scripts\agent-loop.ps1 `
  -TaskFile .\tasks\my-task.md `
  -QualityGate "cd frontend; npm run test:unit; npm run lint; npm run build"
```

Use `-DryRun` to verify command construction without calling either agent or
the quality gate:

```powershell
.\scripts\agent-loop.ps1 -Task "Check command wiring" -AllowDirtyWorktree -DryRun
```

## Safety controls

- Codex always runs with `--sandbox read-only` for plan and review.
- Claude is instructed not to commit, push, deploy, run migrations, change
  credentials, or use destructive Git commands.
- `acceptEdits` is the default Claude permission mode. If commands require
  confirmation, review them interactively or use `-ClaudePermissionMode auto`
  only in a trusted, isolated worktree. Do not use `bypassPermissions` for
  this workflow.
- The quality gate is a local PowerShell command chosen by the operator. Do not
  pass credentials or staging/production commands to it.
- Run artifacts are written under `.codex-artifacts/agent-loop/`, which is
  ignored by Git. They include task text, plan, review, and command logs.
- `-AllowDirtyWorktree` is an escape hatch only: existing diffs then become
  part of Codex's review context, so a clean worktree is the reliable path.

## Handoff

`PASS` means the configured automated gates passed and Codex found no remaining
actionable issue. It does not authorize a merge or deployment. Inspect the Git
diff, run any task-specific manual/browser validation, then commit and open a
review normally.
