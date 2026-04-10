import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GitWatcher } from "../src/watcher.js";
import { createTempRepo, writeFile } from "./helpers.js";
import type { StateDiff, GitState } from "../src/git-state.js";

let repoPath: string;
let cleanup: () => void;

beforeEach(async () => {
  const repo = await createTempRepo();
  repoPath = repo.repoPath;
  cleanup = repo.cleanup;
});

afterEach(() => {
  cleanup();
});

describe("GitWatcher", () => {
  it("captures initial state on start", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const watcher = new GitWatcher(repoPath);
    const state = await watcher.start();

    expect(state.branch).toBeDefined();
    expect(state.headSha).toMatch(/^[0-9a-f]+$/);
    expect(state.repoRoot).toBe(repoPath);

    await watcher.stop();
  });

  it("returns null state before start", () => {
    const watcher = new GitWatcher(repoPath);
    expect(watcher.getCurrentState()).toBeNull();
  });

  it("exposes current state after start", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const watcher = new GitWatcher(repoPath);
    await watcher.start();

    const state = watcher.getCurrentState();
    expect(state).not.toBeNull();
    expect(state!.branch).toBeDefined();

    await watcher.stop();
  });

  it("detects state changes on manual refresh", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const watcher = new GitWatcher(repoPath);
    await watcher.start();

    // Make a change
    await writeFile(repoPath, "new-file.txt", "new content");

    const { diffs, state } = await watcher.refresh();
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.find((d) => d.field === "untracked")).toBeDefined();
    expect(state.untracked).toContain("new-file.txt");

    await watcher.stop();
  });

  it("fires onChange callback when state changes", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const watcher = new GitWatcher(repoPath);

    const receivedDiffs: StateDiff[][] = [];
    watcher.onChange((diffs) => {
      receivedDiffs.push(diffs);
    });

    await watcher.start();

    // Make a change and manually refresh
    await writeFile(repoPath, "triggered.txt", "content");
    await watcher.refresh();

    expect(receivedDiffs.length).toBe(1);
    expect(receivedDiffs[0].find((d) => d.field === "untracked")).toBeDefined();

    await watcher.stop();
  });

  it("does not fire callback when nothing changed", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const watcher = new GitWatcher(repoPath);

    let callCount = 0;
    watcher.onChange(() => {
      callCount++;
    });

    await watcher.start();
    await watcher.refresh();

    expect(callCount).toBe(0);

    await watcher.stop();
  });

  it("detects branch switch on refresh", async () => {
    const { simpleGit } = await import("simple-git");
    const git = simpleGit(repoPath);
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });

    const watcher = new GitWatcher(repoPath);
    await watcher.start();

    await git.checkoutLocalBranch("test-branch");
    const { diffs } = await watcher.refresh();

    expect(diffs.find((d) => d.field === "branch")).toBeDefined();
    expect(diffs.find((d) => d.field === "branch")!.new).toBe("test-branch");

    await watcher.stop();
  });

  it("detects new commit on refresh", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "first" });
    const watcher = new GitWatcher(repoPath);
    await watcher.start();

    await writeFile(repoPath, "file.txt", "v2", { commit: "second" });
    const { diffs } = await watcher.refresh();

    expect(diffs.find((d) => d.field === "headSha")).toBeDefined();

    await watcher.stop();
  });

  it("stops cleanly", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const watcher = new GitWatcher(repoPath);
    await watcher.start();
    await watcher.stop();

    // Should not throw
    expect(watcher.getCurrentState()).not.toBeNull();
  });

  it("can be restarted after stop", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const watcher = new GitWatcher(repoPath);

    await watcher.start();
    await watcher.stop();

    const state = await watcher.start();
    expect(state.branch).toBeDefined();

    await watcher.stop();
  });
});
