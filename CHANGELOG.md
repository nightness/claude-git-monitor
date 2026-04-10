# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-04-10

### Added

- **MCP Server** with 10 git tools:
  - `git_status` — Full repo state: branch, staging, conflicts, upstream divergence, in-progress operations
  - `git_diff` — Staged or unstaged diffs, with optional per-file filtering
  - `git_log` — Recent commit history with author and date
  - `git_branches` — All local/remote branches with tracking info
  - `git_divergence` — Commits ahead/behind between any two branches
  - `git_stashes` — List stash entries
  - `git_file_history` — Commit history for a specific file
  - `git_blame_summary` — Author/ownership breakdown per file
  - `git_watch_start` / `git_watch_stop` / `git_watch_check` — Real-time filesystem watcher on `.git/` and working tree with debounced change detection
- **MCP Resource** `git://state` for raw JSON git state snapshots
- **Hooks**:
  - `SessionStart` hook injects initial git context (branch, HEAD, upstream divergence, stash count) into Claude's context automatically
  - `PostToolUse` hook on Bash commands detects git-modifying operations (`add`, `commit`, `checkout`, `merge`, `rebase`, `pull`, `push`, `fetch`, `reset`, `stash`, `cherry-pick`, `revert`, etc.) and injects updated state as `additionalContext`
- **Skills** (user-invokable):
  - `/git-monitor:status` — Show comprehensive repo state
  - `/git-monitor:divergence [branch]` — Branch comparison with commit details
  - `/git-monitor:changes [file]` — Show staged and unstaged diffs
  - `/git-monitor:log [count] [branch]` — Commit history
- **Git state engine** (`git-state.ts`):
  - Full state capture: branch, HEAD, tracking, ahead/behind, staged/modified/untracked/conflicted files, stash count, merge/rebase/cherry-pick detection
  - State diffing for change detection
  - Branch divergence analysis with commit-level detail
- **Filesystem watcher** (`watcher.ts`):
  - Watches both `.git/` directory (for git operations) and working tree (for file changes)
  - Debounced refresh to avoid thrashing
  - Callback-based change notification
- **Test suite** — 45 tests covering git-state, watcher, and hook scripts using real temporary git repositories
- **Plugin manifest** for Claude Code plugin system
