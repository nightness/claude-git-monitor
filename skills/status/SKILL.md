---
name: status
description: Show comprehensive git repository state — branch, staging area, modified files, conflicts, upstream divergence, stashes, and in-progress operations
user_invocable: true
---

Use the `git_status` MCP tool from the git-monitor server to get the full git state for the current project directory. Present the results clearly to the user. If there are notable conditions (conflicts, divergence from upstream, in-progress operations), highlight them prominently.

If the git-monitor MCP tools are not available, fall back to running `git status`, `git stash list`, and `git rev-list --left-right --count HEAD...@{upstream}` via Bash and format the output similarly.
