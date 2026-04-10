---
name: log
description: Show recent commit history with author and date information
user_invocable: true
args: "[count] [branch]"
---

Show recent commit history.

**Arguments:**
- `$ARGUMENTS` — optional count and/or branch name (e.g., "20" or "feature-branch" or "20 feature-branch")

Use the `git_log` MCP tool from the git-monitor server. Parse the arguments to extract count (number) and branch (string).

If the git-monitor MCP tools are not available, fall back to `git log --oneline -n <count>` via Bash.
