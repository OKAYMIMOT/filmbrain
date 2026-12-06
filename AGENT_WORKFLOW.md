# Multi-Agent Parallel Workflow

This repository uses one branch and one worktree per contributor.

## Branches and worktrees

| Contributor | Branch | Worktree |
|---|---|---|
| Human / user | `work/user` | `filmbrain-user` |
| Copilot | `work/copilot` | `filmbrain-copilot` |
| Antigravity / Gemini | `work/antigravity` | `filmbrain-antigravity` |
| Codex | `work/codex` | `filmbrain-codex` |
| Integration | `integration/multi-agent` | `filmbrain-integration` |

The worktrees are siblings of the main checkout:

```text
.../filmbrain
.../filmbrain-user
.../filmbrain-copilot
.../filmbrain-antigravity
.../filmbrain-codex
.../filmbrain-integration
```

## Shared prompt

When assigning a task to all agents, include:

```text
Task:
- Goal:
- Acceptance criteria:
- Shared interfaces that must remain stable:
- Files you may edit:
- Files you must not edit:
- Tests to run:
- Commit message:
```

Before editing, each agent should:

1. Update its worktree from `integration/multi-agent`.
2. Add or update an ownership claim in this file or in the task prompt.
3. Change only the files assigned to that agent.
4. Run the smallest relevant tests, then `npm test`.
5. Commit the completed work.
6. Push the contributor branch.

## Ownership rules

- Never edit a file claimed by another contributor.
- Shared files such as `package.json`, `AGENT_WORKFLOW.md`, or the final
  integration branch require explicit integration-owner approval.
- Generated files and dependency manifests must have a single owner.
- Database schema changes must have a single owner and should be implemented
  through one migration/schema change.
- Interfaces should be agreed in the prompt or in a small shared contract
  before implementation begins.
- If ownership is unclear, stop and ask the human owner rather than guessing.

## Integration

The integration owner merges contributor branches into
`integration/multi-agent` one at a time:

```powershell
git switch integration/multi-agent
git pull --ff-only
git merge --no-ff work/copilot
git merge --no-ff work/antigravity
git merge --no-ff work/codex
git merge --no-ff work/user
npm test
git push origin integration/multi-agent
```

Resolve conflicts only in the integration worktree. Rebase or merge integration
frequently to keep contributor branches small and current.
