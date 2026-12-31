<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Code review after every development task

Every task that changes code, SQL, config or deploy files ends with a review by the `code-reviewer`
agent (`.claude/agents/code-reviewer.md`). This is a standing request from the project owner, so run
it without asking. Skip it only when nothing but documentation text or images changed.

1. Finish the change and run `npm run check`.
2. Start the `code-reviewer` agent. Tell it what was asked, the base branch if it isn't `main`, and
   the check result. Don't tell it what you think of the code. If `code-reviewer` isn't in your list
   of agents, start a general-purpose agent and have it follow that file.
3. Fix every "Must fix", and every "Should fix" that belongs to this task. If you disagree with a
   finding, say why instead of silently skipping it.
4. If you fixed a "Must fix", run the checks and the reviewer once more, on the fixes. If one is
   still open after that, stop and tell the owner.
5. Put the verdict, what was fixed and what was left in the pull request description under
   "Code review", then hand the work over.
