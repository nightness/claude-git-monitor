# claude-git-monitor

A Claude Code plugin that provides real-time git state monitoring — like VS Code's Source Control panel, but for the CLI.

## Architecture

- **MCP Server** (`src/server.ts`) — Exposes git tools and watches for state changes
- **Git State** (`src/git-state.ts`) — Core git operations using `simple-git`
- **Watcher** (`src/watcher.ts`) — Filesystem watcher on `.git/` and working tree using `chokidar`
- **Hooks** (`hooks/hooks.json`) — PostToolUse hook detects git commands, SessionStart provides initial context
- **Skills** (`skills/`) — User-invokable commands: `/git-monitor:status`, `/git-monitor:divergence`, etc.

## Build

```bash
npm install && npm run build
```

## Plugin Installation

Install as a Claude Code plugin:
```bash
claude plugin install /path/to/claude-git-plugin
```

Or use `--plugin-dir` flag:
```bash
claude --plugin-dir /path/to/claude-git-plugin
```
