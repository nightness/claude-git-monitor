---
name: changes
description: Show detailed file changes — staged and unstaged diffs with context
user_invocable: true
args: "[file_path]"
---

Show the actual content changes in the working tree.

**Arguments:**
- `$ARGUMENTS` — optional file path to filter to a specific file

Use the `git_diff` MCP tool from the git-monitor server to get both staged and unstaged diffs. Show both. If a file path is provided, filter to that file only.

If the git-monitor MCP tools are not available, fall back to running `git diff` and `git diff --cached` via Bash.
