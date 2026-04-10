#!/usr/bin/env bash
# Hook script: Detects git-modifying commands and reports state changes.
# Called by PostToolUse hook after Bash commands.
# Input: JSON on stdin with tool_input.command
# Output: JSON with additionalContext if git state changed.

set -euo pipefail

INPUT=$(cat)

# Extract the command that was run
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null)

if [ -z "$COMMAND" ]; then
  exit 0
fi

# Check if this was a git-modifying command
# Matches: git add, commit, checkout, switch, branch, merge, rebase, pull,
# push, fetch, reset, restore, stash, cherry-pick, revert, tag, rm, mv, clean, am, apply
GIT_PATTERN='git\s+(add|commit|checkout|switch|branch|merge|rebase|pull|push|fetch|reset|restore|stash|cherry-pick|revert|tag|rm|mv|clean|am|apply|bisect|worktree)\b'

if ! echo "$COMMAND" | grep -qP "$GIT_PATTERN"; then
  exit 0
fi

# A git-modifying command was detected — capture current state
REPO_DIR="${CLAUDE_PROJECT_DIR:-.}"

# Get concise status
STATUS=$(cd "$REPO_DIR" && git status --short 2>/dev/null) || exit 0
BRANCH=$(cd "$REPO_DIR" && git branch --show-current 2>/dev/null) || BRANCH="(detached)"
HEAD=$(cd "$REPO_DIR" && git rev-parse --short HEAD 2>/dev/null) || HEAD="(none)"

# Check upstream divergence
AHEAD_BEHIND=""
UPSTREAM=$(cd "$REPO_DIR" && git rev-parse --abbrev-ref '@{upstream}' 2>/dev/null) || true
if [ -n "$UPSTREAM" ]; then
  AHEAD=$(cd "$REPO_DIR" && git rev-list --count '@{upstream}..HEAD' 2>/dev/null) || AHEAD=0
  BEHIND=$(cd "$REPO_DIR" && git rev-list --count 'HEAD..@{upstream}' 2>/dev/null) || BEHIND=0
  if [ "$AHEAD" -gt 0 ] || [ "$BEHIND" -gt 0 ]; then
    AHEAD_BEHIND="↑${AHEAD} ↓${BEHIND} vs ${UPSTREAM}"
  fi
fi

# Check for in-progress operations
OPS=""
GIT_DIR=$(cd "$REPO_DIR" && git rev-parse --git-dir 2>/dev/null) || exit 0
[ -f "$GIT_DIR/MERGE_HEAD" ] && OPS="${OPS} MERGE"
[ -d "$GIT_DIR/rebase-merge" ] || [ -d "$GIT_DIR/rebase-apply" ] && OPS="${OPS} REBASE"
[ -f "$GIT_DIR/CHERRY_PICK_HEAD" ] && OPS="${OPS} CHERRY-PICK"

# Count conflicts
CONFLICTS=$(cd "$REPO_DIR" && git diff --name-only --diff-filter=U 2>/dev/null | wc -l) || CONFLICTS=0

# Build notification
CONTEXT="[git-monitor] State after \`${COMMAND}\`: branch=${BRANCH} head=${HEAD}"
[ -n "$AHEAD_BEHIND" ] && CONTEXT="${CONTEXT} ${AHEAD_BEHIND}"
[ -n "$OPS" ] && CONTEXT="${CONTEXT} [IN PROGRESS:${OPS}]"
[ "$CONFLICTS" -gt 0 ] && CONTEXT="${CONTEXT} [${CONFLICTS} CONFLICTS]"

# Add file summary if there are changes
STAGED=$(echo "$STATUS" | grep -cP '^[MADRCU]' 2>/dev/null) || STAGED=0
MODIFIED=$(echo "$STATUS" | grep -cP '^.[MADRCU]' 2>/dev/null) || MODIFIED=0
UNTRACKED=$(echo "$STATUS" | grep -cP '^\?\?' 2>/dev/null) || UNTRACKED=0

[ "$STAGED" -gt 0 ] && CONTEXT="${CONTEXT} staged=${STAGED}"
[ "$MODIFIED" -gt 0 ] && CONTEXT="${CONTEXT} modified=${MODIFIED}"
[ "$UNTRACKED" -gt 0 ] && CONTEXT="${CONTEXT} untracked=${UNTRACKED}"

# Output JSON for Claude to consume as additional context
jq -n --arg ctx "$CONTEXT" '{"additionalContext": $ctx}'
