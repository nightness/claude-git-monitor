#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  captureGitState,
  getBranchDivergence,
  getRecentLog,
  getStashList,
  getDiff,
  getAllBranches,
  type GitState,
  type StateDiff,
} from "./git-state.js";
import { GitWatcher } from "./watcher.js";

// Resolve repo path from env or cwd
const REPO_PATH = process.env.GIT_MONITOR_REPO || process.env.CLAUDE_PROJECT_DIR || process.cwd();

const server = new McpServer({
  name: "git-monitor",
  version: "0.1.0",
});

let watcher: GitWatcher | null = null;
let pendingNotifications: string[] = [];

// ── Formatting helpers ──────────────────────────────────────────────────

function formatState(state: GitState): string {
  const lines: string[] = [];
  lines.push(`## Git State: ${state.repoRoot}`);
  lines.push("");

  // Branch & HEAD
  lines.push(`**Branch:** ${state.branch} (${state.headSha || "no commits"})`);
  if (state.tracking) {
    const divergence =
      state.ahead || state.behind
        ? ` — ${state.ahead ? `↑${state.ahead}` : ""}${state.behind ? `↓${state.behind}` : ""}`
        : " — up to date";
    lines.push(`**Tracking:** ${state.tracking}${divergence}`);
  }

  // In-progress operations
  const ops: string[] = [];
  if (state.isMerging) ops.push("MERGE");
  if (state.isRebasing) ops.push("REBASE");
  if (state.isCherryPicking) ops.push("CHERRY-PICK");
  if (ops.length) lines.push(`**In Progress:** ${ops.join(", ")}`);

  // Staged
  if (state.staged.length) {
    lines.push("");
    lines.push(`### Staged (${state.staged.length})`);
    for (const f of state.staged) lines.push(`  ${f.status} ${f.path}`);
  }

  // Modified (unstaged)
  if (state.modified.length) {
    lines.push("");
    lines.push(`### Modified (unstaged) (${state.modified.length})`);
    for (const f of state.modified) lines.push(`  ${f.status} ${f.path}`);
  }

  // Untracked
  if (state.untracked.length) {
    lines.push("");
    lines.push(`### Untracked (${state.untracked.length})`);
    for (const f of state.untracked) lines.push(`  ? ${f}`);
  }

  // Conflicts
  if (state.conflicted.length) {
    lines.push("");
    lines.push(`### ⚠ Conflicts (${state.conflicted.length})`);
    for (const f of state.conflicted) lines.push(`  ! ${f}`);
  }

  // Stashes
  if (state.stashCount) {
    lines.push("");
    lines.push(`**Stashes:** ${state.stashCount}`);
  }

  // Clean check
  if (
    !state.staged.length &&
    !state.modified.length &&
    !state.untracked.length &&
    !state.conflicted.length
  ) {
    lines.push("");
    lines.push("Working tree is **clean**.");
  }

  return lines.join("\n");
}

function formatDiffs(diffs: StateDiff[], state: GitState): string {
  const lines: string[] = [];
  lines.push("## Git State Changed");
  lines.push("");

  for (const d of diffs) {
    switch (d.field) {
      case "branch":
        lines.push(`**Branch switched:** ${d.old} → ${d.new}`);
        break;
      case "headSha":
        lines.push(`**New commit:** ${d.old} → ${d.new}`);
        break;
      case "ahead":
        lines.push(`**Ahead of upstream:** ${d.old} → ${d.new}`);
        break;
      case "behind":
        lines.push(`**Behind upstream:** ${d.old} → ${d.new}`);
        break;
      case "tracking":
        lines.push(`**Tracking changed:** ${d.old || "none"} → ${d.new || "none"}`);
        break;
      case "staged":
        lines.push(`**Staging area changed** (${(d.new as unknown[]).length} files)`);
        break;
      case "modified":
        lines.push(`**Working tree changed** (${(d.new as unknown[]).length} files)`);
        break;
      case "untracked":
        lines.push(`**Untracked files changed** (${(d.new as unknown[]).length} files)`);
        break;
      case "conflicted":
        lines.push(`**Conflicts changed** (${(d.new as unknown[]).length} files)`);
        break;
      case "stashCount":
        lines.push(`**Stash count:** ${d.old} → ${d.new}`);
        break;
      case "isMerging":
        lines.push(d.new ? "**Merge started**" : "**Merge resolved**");
        break;
      case "isRebasing":
        lines.push(d.new ? "**Rebase started**" : "**Rebase completed**");
        break;
      case "isCherryPicking":
        lines.push(d.new ? "**Cherry-pick started**" : "**Cherry-pick completed**");
        break;
      default:
        lines.push(`**${d.field}:** ${JSON.stringify(d.old)} → ${JSON.stringify(d.new)}`);
    }
  }

  return lines.join("\n");
}

// ── Tools ───────────────────────────────────────────────────────────────

server.tool("git_status", "Get full git repository state — branch, staging, modified files, conflicts, stashes, upstream divergence, and in-progress operations", {
  repo_path: z.string().optional().describe("Path to git repo (defaults to project dir)"),
}, async ({ repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const state = await captureGitState(repoPath);
  return { content: [{ type: "text", text: formatState(state) }] };
});

server.tool("git_diff", "Show file diffs — staged or unstaged changes, optionally filtered to a specific file", {
  staged: z.boolean().optional().default(false).describe("Show staged (cached) diff"),
  path: z.string().optional().describe("Filter diff to specific file path"),
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ staged, path, repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const diff = await getDiff(repoPath, staged, path);
  if (!diff.trim()) {
    return { content: [{ type: "text", text: staged ? "No staged changes." : "No unstaged changes." }] };
  }
  return { content: [{ type: "text", text: diff }] };
});

server.tool("git_log", "Show recent commit history", {
  count: z.number().optional().default(15).describe("Number of commits to show"),
  branch: z.string().optional().describe("Branch to show log for"),
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ count, branch, repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const commits = await getRecentLog(repoPath, count, branch);
  if (!commits.length) {
    return { content: [{ type: "text", text: "No commits found." }] };
  }
  const text = commits
    .map((c) => `${c.hash} ${c.date} (${c.author}) ${c.message}`)
    .join("\n");
  return { content: [{ type: "text", text: `## Recent Commits\n\n${text}` }] };
});

server.tool("git_branches", "List all branches with tracking info and identify the current branch", {
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const info = await getAllBranches(repoPath);
  const lines: string[] = [];
  lines.push(`## Branches`);
  lines.push(`\n**Current:** ${info.current}`);
  lines.push(`\n### Local (${info.local.length})`);
  for (const b of info.local) {
    const track = info.tracking[b] ? ` → ${info.tracking[b]}` : "";
    const marker = b === info.current ? " *" : "";
    lines.push(`  ${b}${marker}${track}`);
  }
  if (info.remote.length) {
    lines.push(`\n### Remote (${info.remote.length})`);
    for (const b of info.remote) lines.push(`  ${b}`);
  }
  return { content: [{ type: "text", text: lines.join("\n") }] };
});

server.tool("git_divergence", "Compare two branches — show commits ahead/behind with details. Essential for detecting when upstream has changed.", {
  branch: z.string().describe("Branch to check"),
  compare_to: z.string().optional().default("main").describe("Branch to compare against (default: main)"),
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ branch, compare_to, repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const div = await getBranchDivergence(repoPath, branch, compare_to);
  const lines: string[] = [];
  lines.push(`## Branch Divergence: ${div.branch} vs ${div.compareTo}`);
  lines.push("");
  lines.push(`**${div.branch}** is ${div.aheadCount} commits ahead, ${div.behindCount} commits behind **${div.compareTo}**`);

  if (div.aheadCommits.length) {
    lines.push(`\n### Commits in ${div.branch} not in ${div.compareTo} (${div.aheadCount})`);
    for (const c of div.aheadCommits) {
      lines.push(`  ${c.hash} ${c.message} (${c.author})`);
    }
  }
  if (div.behindCommits.length) {
    lines.push(`\n### Commits in ${div.compareTo} not in ${div.branch} (${div.behindCount})`);
    for (const c of div.behindCommits) {
      lines.push(`  ${c.hash} ${c.message} (${c.author})`);
    }
  }
  if (!div.aheadCount && !div.behindCount) {
    lines.push("\nBranches are in sync.");
  }
  return { content: [{ type: "text", text: lines.join("\n") }] };
});

server.tool("git_stashes", "List all stashes with details", {
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const stashes = await getStashList(repoPath);
  if (!stashes.length) {
    return { content: [{ type: "text", text: "No stashes." }] };
  }
  const text = stashes
    .map((s, i) => `stash@{${i}} ${s.hash} ${s.message} (${s.date})`)
    .join("\n");
  return { content: [{ type: "text", text: `## Stashes\n\n${text}` }] };
});

server.tool("git_watch_start", "Start watching a git repository for real-time state changes. Changes are accumulated and returned on next check.", {
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  if (watcher) {
    await watcher.stop();
  }
  watcher = new GitWatcher(repoPath);
  pendingNotifications = [];

  watcher.onChange((diffs, _prev, curr) => {
    const notification = formatDiffs(diffs, curr);
    pendingNotifications.push(notification);
  });

  const state = await watcher.start();
  return {
    content: [{
      type: "text",
      text: `Watching ${repoPath} for git state changes.\n\n${formatState(state)}`,
    }],
  };
});

server.tool("git_watch_stop", "Stop watching git repository", {}, async () => {
  if (watcher) {
    await watcher.stop();
    watcher = null;
    pendingNotifications = [];
    return { content: [{ type: "text", text: "Stopped watching git repository." }] };
  }
  return { content: [{ type: "text", text: "No active watcher." }] };
});

server.tool("git_watch_check", "Check for accumulated git state change notifications since last check", {}, async () => {
  if (!watcher) {
    return { content: [{ type: "text", text: "No active watcher. Use git_watch_start first." }] };
  }

  // Force a fresh refresh
  const { diffs, state } = await watcher.refresh();

  const notifications = [...pendingNotifications];
  pendingNotifications = [];

  if (notifications.length === 0 && diffs.length === 0) {
    return { content: [{ type: "text", text: "No git state changes since last check." }] };
  }

  const text = notifications.length
    ? notifications.join("\n\n---\n\n")
    : formatDiffs(diffs, state);

  return { content: [{ type: "text", text }] };
});

server.tool("git_file_history", "Show commit history for a specific file", {
  file_path: z.string().describe("Path to the file (relative to repo root)"),
  count: z.number().optional().default(10).describe("Number of commits to show"),
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ file_path, count, repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const { simpleGit } = await import("simple-git");
  const git = simpleGit(repoPath);
  const log = await git.log({ maxCount: count, file: file_path });
  if (!log.all.length) {
    return { content: [{ type: "text", text: `No history for ${file_path}.` }] };
  }
  const text = log.all
    .map((c) => `${c.hash.slice(0, 8)} ${c.date} (${c.author_name}) ${c.message}`)
    .join("\n");
  return { content: [{ type: "text", text: `## History: ${file_path}\n\n${text}` }] };
});

server.tool("git_blame_summary", "Show who last modified each section of a file — useful for understanding code ownership", {
  file_path: z.string().describe("Path to the file (relative to repo root)"),
  repo_path: z.string().optional().describe("Path to git repo"),
}, async ({ file_path, repo_path }) => {
  const repoPath = repo_path || REPO_PATH;
  const { simpleGit } = await import("simple-git");
  const git = simpleGit(repoPath);
  try {
    const blame = await git.raw(["blame", "--porcelain", file_path]);
    // Summarize by author
    const authorLines: Record<string, number> = {};
    for (const line of blame.split("\n")) {
      if (line.startsWith("author ")) {
        const author = line.slice(7);
        authorLines[author] = (authorLines[author] || 0) + 1;
      }
    }
    const entries = Object.entries(authorLines)
      .sort(([, a], [, b]) => b - a)
      .map(([author, lines]) => `  ${author}: ${lines} lines`);
    return {
      content: [{
        type: "text",
        text: `## Blame Summary: ${file_path}\n\n${entries.join("\n")}`,
      }],
    };
  } catch {
    return { content: [{ type: "text", text: `Cannot blame ${file_path} — file may not be tracked.` }] };
  }
});

// ── Resources ───────────────────────────────────────────────────────────

server.resource("git-state", "git://state", async (uri) => {
  const state = watcher?.getCurrentState() || await captureGitState(REPO_PATH);
  return {
    contents: [{
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(state, null, 2),
    }],
  };
});

// ── Start ───────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("git-monitor MCP server started");
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
