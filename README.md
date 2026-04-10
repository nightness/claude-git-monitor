# git-monitor

Real-time git state monitoring for [Claude Code](https://claude.ai/code) — like VS Code's Source Control panel, but for the CLI.

Claude Code gains automatic awareness of git state changes as you work. Branch switches, commits, staging, merge conflicts, upstream divergence, and in-progress operations are all detected and surfaced without you having to ask.

## Features

- **Automatic notifications** — Hooks detect git-modifying commands and inject state updates into Claude's context
- **Session awareness** — Claude starts every session knowing the current branch, HEAD, upstream status, and any in-progress operations
- **Branch divergence analysis** — Compare any two branches with commit-level detail to see exactly what's ahead/behind
- **Conflict detection** — Merge conflicts, in-progress rebases, and cherry-picks are highlighted immediately
- **Real-time file watching** — Optional filesystem watcher on `.git/` and the working tree with debounced change detection
- **Full git toolkit** — Status, diff, log, branches, stashes, blame, and file history available as MCP tools
- **User-invokable skills** — Quick access via `/git-monitor:status`, `/git-monitor:divergence`, etc.

## Installation

### Prerequisites

- Node.js 18+
- Claude Code CLI

### Build

```bash
git clone https://github.com/nightness/claude-git-monitor.git
cd claude-git-monitor
npm install
npm run build
```

### Install as a Claude Code plugin

```bash
claude plugin install /path/to/claude-git-monitor
```

Or load it directly with a flag:

```bash
claude --plugin-dir /path/to/claude-git-monitor
```

## How It Works

The plugin has three layers that work together:

### 1. Hooks — Automatic State Injection

**SessionStart** — When Claude starts a session in a git repo, it immediately receives context like:

```
[git-monitor] Session started in git repo: branch=main head=a1b2c3d tracking=origin/main ↑0 ↓2 stashes=1
```

**PostToolUse** — After any Bash command that modifies git state (`git add`, `commit`, `checkout`, `merge`, `rebase`, `pull`, `push`, `fetch`, `reset`, `stash`, `cherry-pick`, `revert`, etc.), Claude receives an update:

```
[git-monitor] State after `git checkout feature`: branch=feature head=d4e5f6a ↑3 ↓0 modified=2
```

### 2. MCP Server — On-Demand Git Tools

Ten tools are exposed via the Model Context Protocol:

| Tool | Description |
|------|-------------|
| `git_status` | Full repo state — branch, staging, conflicts, upstream divergence, in-progress ops |
| `git_diff` | Staged or unstaged diffs, optionally filtered to a specific file |
| `git_log` | Recent commit history with author and date |
| `git_branches` | All local/remote branches with tracking info |
| `git_divergence` | Commits ahead/behind between any two branches with commit details |
| `git_stashes` | List stash entries |
| `git_file_history` | Commit history for a specific file |
| `git_blame_summary` | Author/ownership breakdown per file |
| `git_watch_start` | Start real-time filesystem watcher |
| `git_watch_check` | Poll accumulated state change notifications |

A `git://state` resource is also available for raw JSON snapshots.

### 3. Skills — User-Invokable Commands

| Skill | Description |
|-------|-------------|
| `/git-monitor:status` | Show comprehensive repo state |
| `/git-monitor:divergence [branch]` | Compare current branch against another (default: `main`) |
| `/git-monitor:changes [file]` | Show staged and unstaged diffs |
| `/git-monitor:log [count] [branch]` | Show commit history |

## Architecture

```
claude-git-monitor/
├── src/
│   ├── server.ts          # MCP server — tools, resources, watcher lifecycle
│   ├── git-state.ts       # Git operations — state capture, diffing, divergence
│   └── watcher.ts         # Filesystem watcher with debounced change detection
├── hooks/
│   └── hooks.json         # SessionStart + PostToolUse hook definitions
├── bin/
│   ├── session-git-init.sh   # SessionStart hook script
│   └── on-git-change.sh      # PostToolUse hook script
├── skills/
│   ├── status/SKILL.md
│   ├── divergence/SKILL.md
│   ├── changes/SKILL.md
│   └── log/SKILL.md
├── tests/                 # 45 tests against real temporary git repos
├── .claude-plugin/
│   └── plugin.json        # Plugin manifest
└── .mcp.json              # MCP server configuration
```

### Key Design Decisions

- **Real git repos in tests** — No mocking. Every test creates a temporary git repo, performs real git operations, and verifies the results. This catches integration issues that mocks would hide.
- **Debounced watching** — The filesystem watcher debounces events (500ms default) to avoid thrashing during rapid git operations like rebases.
- **Hook-based detection over polling** — The PostToolUse hook only fires after Bash commands, so there's zero overhead during non-git work. A regex filter further limits it to git-modifying commands only.
- **Graceful degradation** — Skills fall back to raw `git` commands if the MCP server isn't available.

## Development

```bash
npm run build          # Compile TypeScript
npm run watch          # Watch mode
npm test               # Run tests (45 tests)
npm run test:watch     # Watch mode for tests
```

## License

MIT
