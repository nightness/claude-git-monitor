import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { simpleGit } from "simple-git";
import {
  captureGitState,
  diffStates,
  getBranchDivergence,
  getRecentLog,
  getStashList,
  getDiff,
  getAllBranches,
} from "../src/git-state.js";
import { createTempRepo, writeFile } from "./helpers.js";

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

describe("captureGitState", () => {
  it("captures state for a fresh repo with no commits", async () => {
    const state = await captureGitState(repoPath);
    expect(state.repoRoot).toBe(repoPath);
    expect(state.branch).toBeDefined();
    expect(state.headSha).toBe("");
    expect(state.staged).toEqual([]);
    expect(state.modified).toEqual([]);
    expect(state.untracked).toEqual([]);
    expect(state.conflicted).toEqual([]);
    expect(state.stashCount).toBe(0);
    expect(state.isMerging).toBe(false);
    expect(state.isRebasing).toBe(false);
    expect(state.isCherryPicking).toBe(false);
  });

  it("detects untracked files", async () => {
    await writeFile(repoPath, "hello.txt", "hello world");
    const state = await captureGitState(repoPath);
    expect(state.untracked).toContain("hello.txt");
  });

  it("detects staged files", async () => {
    await writeFile(repoPath, "staged.txt", "staged content", { stage: true });
    const state = await captureGitState(repoPath);
    expect(state.staged.length).toBe(1);
    expect(state.staged[0].path).toBe("staged.txt");
    expect(state.staged[0].status).toBe("A");
  });

  it("detects modified unstaged files", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "initial" });
    await writeFile(repoPath, "file.txt", "v2");
    const state = await captureGitState(repoPath);
    expect(state.modified.length).toBe(1);
    expect(state.modified[0].path).toBe("file.txt");
    expect(state.modified[0].status).toBe("M");
  });

  it("captures HEAD sha after a commit", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "first commit" });
    const state = await captureGitState(repoPath);
    expect(state.headSha).toMatch(/^[0-9a-f]{7,}$/);
  });

  it("captures current branch name", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const git = simpleGit(repoPath);
    await git.checkoutLocalBranch("feature-branch");
    const state = await captureGitState(repoPath);
    expect(state.branch).toBe("feature-branch");
  });

  it("detects merge conflicts", async () => {
    const git = simpleGit(repoPath);
    await writeFile(repoPath, "conflict.txt", "base", { commit: "base" });

    await git.checkoutLocalBranch("branch-a");
    await writeFile(repoPath, "conflict.txt", "version A", { commit: "change A" });

    await git.checkout("master");
    await writeFile(repoPath, "conflict.txt", "version B", { commit: "change B" });

    try {
      await git.merge(["branch-a"]);
    } catch {
      // Expected merge conflict
    }

    const state = await captureGitState(repoPath);
    expect(state.conflicted).toContain("conflict.txt");
    expect(state.isMerging).toBe(true);
  });

  it("detects stashes", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    await writeFile(repoPath, "file.txt", "modified");
    const git = simpleGit(repoPath);
    await git.stash();
    const state = await captureGitState(repoPath);
    expect(state.stashCount).toBe(1);
  });
});

describe("diffStates", () => {
  it("returns empty array for identical states", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const state = await captureGitState(repoPath);
    const diffs = diffStates(state, state);
    expect(diffs).toEqual([]);
  });

  it("detects branch change", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const state1 = await captureGitState(repoPath);

    const git = simpleGit(repoPath);
    await git.checkoutLocalBranch("new-branch");
    const state2 = await captureGitState(repoPath);

    const diffs = diffStates(state1, state2);
    expect(diffs.find((d) => d.field === "branch")).toBeDefined();
    expect(diffs.find((d) => d.field === "branch")!.new).toBe("new-branch");
  });

  it("detects HEAD change after commit", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "first" });
    const state1 = await captureGitState(repoPath);

    await writeFile(repoPath, "file.txt", "v2", { commit: "second" });
    const state2 = await captureGitState(repoPath);

    const diffs = diffStates(state1, state2);
    expect(diffs.find((d) => d.field === "headSha")).toBeDefined();
  });

  it("detects staging area changes", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const state1 = await captureGitState(repoPath);

    await writeFile(repoPath, "new.txt", "new", { stage: true });
    const state2 = await captureGitState(repoPath);

    const diffs = diffStates(state1, state2);
    expect(diffs.find((d) => d.field === "staged")).toBeDefined();
  });

  it("detects untracked file changes", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const state1 = await captureGitState(repoPath);

    await writeFile(repoPath, "untracked.txt", "hello");
    const state2 = await captureGitState(repoPath);

    const diffs = diffStates(state1, state2);
    expect(diffs.find((d) => d.field === "untracked")).toBeDefined();
  });

  it("detects stash count change", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    const state1 = await captureGitState(repoPath);

    await writeFile(repoPath, "file.txt", "v2");
    const git = simpleGit(repoPath);
    await git.stash();
    const state2 = await captureGitState(repoPath);

    const diffs = diffStates(state1, state2);
    expect(diffs.find((d) => d.field === "stashCount")).toBeDefined();
    expect(diffs.find((d) => d.field === "stashCount")!.new).toBe(1);
  });
});

describe("getBranchDivergence", () => {
  it("shows divergence between branches", async () => {
    const git = simpleGit(repoPath);
    await writeFile(repoPath, "file.txt", "base", { commit: "base" });

    await git.checkoutLocalBranch("feature");
    await writeFile(repoPath, "feature.txt", "feature work", { commit: "feature commit" });

    await git.checkout("master");
    await writeFile(repoPath, "master.txt", "master work", { commit: "master commit" });

    const div = await getBranchDivergence(repoPath, "feature", "master");
    expect(div.branch).toBe("feature");
    expect(div.compareTo).toBe("master");
    expect(div.aheadCount).toBe(1);
    expect(div.behindCount).toBe(1);
    expect(div.aheadCommits).toHaveLength(1);
    expect(div.aheadCommits[0].message).toBe("feature commit");
    expect(div.behindCommits).toHaveLength(1);
    expect(div.behindCommits[0].message).toBe("master commit");
  });

  it("shows zero divergence for same branch", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const div = await getBranchDivergence(repoPath, "master", "master");
    expect(div.aheadCount).toBe(0);
    expect(div.behindCount).toBe(0);
  });

  it("handles branch with only ahead commits", async () => {
    const git = simpleGit(repoPath);
    await writeFile(repoPath, "file.txt", "base", { commit: "base" });

    await git.checkoutLocalBranch("feature");
    await writeFile(repoPath, "a.txt", "a", { commit: "commit 1" });
    await writeFile(repoPath, "b.txt", "b", { commit: "commit 2" });

    const div = await getBranchDivergence(repoPath, "feature", "master");
    expect(div.aheadCount).toBe(2);
    expect(div.behindCount).toBe(0);
  });
});

describe("getRecentLog", () => {
  it("returns commit history", async () => {
    await writeFile(repoPath, "a.txt", "a", { commit: "first" });
    await writeFile(repoPath, "b.txt", "b", { commit: "second" });
    await writeFile(repoPath, "c.txt", "c", { commit: "third" });

    const log = await getRecentLog(repoPath, 10);
    expect(log).toHaveLength(3);
    expect(log[0].message).toBe("third");
    expect(log[2].message).toBe("first");
    expect(log[0].author).toBe("Test User");
  });

  it("respects maxCount", async () => {
    await writeFile(repoPath, "a.txt", "a", { commit: "first" });
    await writeFile(repoPath, "b.txt", "b", { commit: "second" });
    await writeFile(repoPath, "c.txt", "c", { commit: "third" });

    const log = await getRecentLog(repoPath, 2);
    expect(log).toHaveLength(2);
  });
});

describe("getStashList", () => {
  it("returns empty for no stashes", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const stashes = await getStashList(repoPath);
    expect(stashes).toEqual([]);
  });

  it("returns stash entries", async () => {
    await writeFile(repoPath, "file.txt", "v1", { commit: "init" });
    await writeFile(repoPath, "file.txt", "v2");
    const git = simpleGit(repoPath);
    await git.stash(["push", "-m", "my stash"]);

    const stashes = await getStashList(repoPath);
    expect(stashes).toHaveLength(1);
    expect(stashes[0].message).toContain("my stash");
  });
});

describe("getDiff", () => {
  it("returns unstaged diff", async () => {
    await writeFile(repoPath, "file.txt", "line1\n", { commit: "init" });
    await writeFile(repoPath, "file.txt", "line1\nline2\n");

    const diff = await getDiff(repoPath, false);
    expect(diff).toContain("+line2");
  });

  it("returns staged diff", async () => {
    await writeFile(repoPath, "file.txt", "line1\n", { commit: "init" });
    await writeFile(repoPath, "file.txt", "line1\nline2\n", { stage: true });

    const diff = await getDiff(repoPath, true);
    expect(diff).toContain("+line2");
  });

  it("returns empty string for no changes", async () => {
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    const diff = await getDiff(repoPath, false);
    expect(diff.trim()).toBe("");
  });

  it("filters by file path", async () => {
    await writeFile(repoPath, "a.txt", "a\n", { commit: "init a" });
    await writeFile(repoPath, "b.txt", "b\n", { commit: "init b" });
    await writeFile(repoPath, "a.txt", "a modified\n");
    await writeFile(repoPath, "b.txt", "b modified\n");

    const diff = await getDiff(repoPath, false, "a.txt");
    expect(diff).toContain("a.txt");
    expect(diff).not.toContain("b.txt");
  });
});

describe("getAllBranches", () => {
  it("lists local branches", async () => {
    const git = simpleGit(repoPath);
    await writeFile(repoPath, "file.txt", "content", { commit: "init" });
    await git.checkoutLocalBranch("feature-1");
    await git.checkoutLocalBranch("feature-2");
    await git.checkout("master");

    const branches = await getAllBranches(repoPath);
    expect(branches.current).toBe("master");
    expect(branches.local).toContain("master");
    expect(branches.local).toContain("feature-1");
    expect(branches.local).toContain("feature-2");
  });
});
