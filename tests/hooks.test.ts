import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import path from "path";
import { createTempRepo, writeFile } from "./helpers.js";

const HOOK_SCRIPT = path.resolve("bin/on-git-change.sh");
const SESSION_SCRIPT = path.resolve("bin/session-git-init.sh");

function runHook(script: string, input: object, env: Record<string, string> = {}): string {
  try {
    const result = execFileSync("bash", [script], {
      input: JSON.stringify(input),
      encoding: "utf-8",
      env: { ...process.env, ...env },
      timeout: 10000,
    });
    return result;
  } catch (e: unknown) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    if (err.status === 0) return err.stdout || "";
    return "";
  }
}

describe("on-git-change hook", () => {
  it("outputs nothing for non-git commands", () => {
    const output = runHook(HOOK_SCRIPT, {
      tool_input: { command: "ls -la" },
    });
    expect(output.trim()).toBe("");
  });

  it("outputs nothing for git read-only commands", () => {
    const output = runHook(HOOK_SCRIPT, {
      tool_input: { command: "git status" },
    });
    expect(output.trim()).toBe("");
  });

  it("outputs context for git add", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "content", { commit: "init" });
      const output = runHook(
        HOOK_SCRIPT,
        { tool_input: { command: "git add ." } },
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("[git-monitor]");
      expect(parsed.additionalContext).toContain("branch=");
    } finally {
      cleanup();
    }
  });

  it("outputs context for git commit", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "content", { commit: "init" });
      const output = runHook(
        HOOK_SCRIPT,
        { tool_input: { command: 'git commit -m "test"' } },
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("[git-monitor]");
    } finally {
      cleanup();
    }
  });

  it("outputs context for git checkout", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "content", { commit: "init" });
      const output = runHook(
        HOOK_SCRIPT,
        { tool_input: { command: "git checkout -b new-branch" } },
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("[git-monitor]");
    } finally {
      cleanup();
    }
  });

  it("outputs context for git merge", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "content", { commit: "init" });
      const output = runHook(
        HOOK_SCRIPT,
        { tool_input: { command: "git merge feature" } },
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("[git-monitor]");
    } finally {
      cleanup();
    }
  });

  it("handles missing command gracefully", () => {
    const output = runHook(HOOK_SCRIPT, { tool_input: {} });
    expect(output.trim()).toBe("");
  });
});

describe("session-git-init hook", () => {
  it("outputs git context for a valid repo", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "content", { commit: "init" });
      const output = runHook(
        SESSION_SCRIPT,
        {},
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("[git-monitor]");
      expect(parsed.additionalContext).toContain("branch=");
      expect(parsed.additionalContext).toContain("head=");
    } finally {
      cleanup();
    }
  });

  it("reports stash count", async () => {
    const { repoPath, cleanup } = await createTempRepo();
    try {
      await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
      await writeFile(repoPath, "file.txt", "v2");
      const { simpleGit } = await import("simple-git");
      const git = simpleGit(repoPath);
      await git.stash();

      const output = runHook(
        SESSION_SCRIPT,
        {},
        { CLAUDE_PROJECT_DIR: repoPath }
      );
      const parsed = JSON.parse(output);
      expect(parsed.additionalContext).toContain("stashes=1");
    } finally {
      cleanup();
    }
  });
});
