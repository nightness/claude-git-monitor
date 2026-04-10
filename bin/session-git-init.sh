#!/usr/bin/env bash
# Hook script: Provides initial git context when a Claude session starts.
# Called by SessionStart hook.

set -euo pipefail

REPO_DIR="${CLAUDE_PROJECT_DIR:-.}"

# Check if this is a git repo
if ! cd "$REPO_DIR" && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  exit 0
fi

cd "$REPO_DIR"

BRANCH=$(git branch --show-current 2>/dev/null) || BRANCH="(detached)"
HEAD=$(git rev-parse --short HEAD 2>/dev/null) || HEAD="(none)"
STATUS=$(git status --short 2>/dev/null) || STATUS=""

# Upstream info
UPSTREAM_INFO=""
UPSTREAM=$(git rev-parse --abbrev-ref '@{upstream}' 2>/dev/null) || true
if [ -n "$UPSTREAM" ]; then
  AHEAD=$(git rev-list --count '@{upstream}..HEAD' 2>/dev/null) || AHEAD=0
  BEHIND=$(git rev-list --count 'HEAD..@{upstream}' 2>/dev/null) || BEHIND=0
  UPSTREAM_INFO="tracking=${UPSTREAM} ↑${AHEAD} ↓${BEHIND}"
fi

# In-progress operations
GIT_DIR=$(git rev-parse --git-dir 2>/dev/null) || exit 0
OPS=""
[ -f "$GIT_DIR/MERGE_HEAD" ] && OPS="${OPS} MERGE"
[ -d "$GIT_DIR/rebase-merge" ] || [ -d "$GIT_DIR/rebase-apply" ] && OPS="${OPS} REBASE"
[ -f "$GIT_DIR/CHERRY_PICK_HEAD" ] && OPS="${OPS} CHERRY-PICK"

# Stash count
STASH_COUNT=$(git stash list 2>/dev/null | wc -l) || STASH_COUNT=0

# Count changes
STAGED=$(echo "$STATUS" | grep -cP '^[MADRCU]' 2>/dev/null) || STAGED=0
MODIFIED=$(echo "$STATUS" | grep -cP '^.[MADRCU]' 2>/dev/null) || MODIFIED=0
UNTRACKED=$(echo "$STATUS" | grep -cP '^\?\?' 2>/dev/null) || UNTRACKED=0
CONFLICTS=$(git diff --name-only --diff-filter=U 2>/dev/null | wc -l) || CONFLICTS=0

CONTEXT="[git-monitor] Session started in git repo: branch=${BRANCH} head=${HEAD}"
[ -n "$UPSTREAM_INFO" ] && CONTEXT="${CONTEXT} ${UPSTREAM_INFO}"
[ -n "$OPS" ] && CONTEXT="${CONTEXT} [IN PROGRESS:${OPS}]"
[ "$CONFLICTS" -gt 0 ] && CONTEXT="${CONTEXT} [${CONFLICTS} CONFLICTS]"
[ "$STAGED" -gt 0 ] && CONTEXT="${CONTEXT} staged=${STAGED}"
[ "$MODIFIED" -gt 0 ] && CONTEXT="${CONTEXT} modified=${MODIFIED}"
[ "$UNTRACKED" -gt 0 ] && CONTEXT="${CONTEXT} untracked=${UNTRACKED}"
[ "$STASH_COUNT" -gt 0 ] && CONTEXT="${CONTEXT} stashes=${STASH_COUNT}"

jq -n --arg ctx "$CONTEXT" '{"additionalContext": $ctx}'
