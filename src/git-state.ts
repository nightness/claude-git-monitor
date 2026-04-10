import { simpleGit, SimpleGit, StatusResult, BranchSummary, LogResult } from "simple-git";

export interface GitState {
  /** Absolute path to the repo root */
  repoRoot: string;
  /** Current branch name */
  branch: string;
  /** Current HEAD commit hash (short) */
  headSha: string;
  /** Tracking remote branch, if any */
  tracking: string | null;
  /** Commits ahead of upstream */
  ahead: number;
  /** Commits behind upstream */
  behind: number;
  /** Staged files */
  staged: FileChange[];
  /** Unstaged modified files */
  modified: FileChange[];
  /** Untracked files */
  untracked: string[];
  /** Merge conflicts */
  conflicted: string[];
  /** Number of stashes */
  stashCount: number;
  /** Whether a merge is in progress */
  isMerging: boolean;
  /** Whether a rebase is in progress */
  isRebasing: boolean;
  /** Whether a cherry-pick is in progress */
  isCherryPicking: boolean;
  /** Timestamp of this snapshot */
  timestamp: number;
}

export interface FileChange {
  path: string;
  /** M=modified, A=added, D=deleted, R=renamed, C=copied */
  status: string;
}

export interface BranchDivergence {
  branch: string;
  compareTo: string;
  aheadCount: number;
  behindCount: number;
  aheadCommits: CommitSummary[];
  behindCommits: CommitSummary[];
}

export interface CommitSummary {
  hash: string;
  message: string;
  author: string;
  date: string;
}

export interface StateDiff {
  field: string;
  old: unknown;
  new: unknown;
}

function parseFileChanges(files: StatusResult["files"], filter: (f: { index: string; working_dir: string }) => boolean, getStatus: (f: { index: string; working_dir: string }) => string): FileChange[] {
  return files
    .filter(filter)
    .map((f) => ({ path: f.path, status: getStatus(f) }));
}

export async function captureGitState(repoPath: string): Promise<GitState> {
  const git = simpleGit(repoPath);

  const [status, branchSummary, stashList, repoRoot] = await Promise.all([
    git.status(),
    git.branch(),
    git.stashList(),
    git.revparse(["--show-toplevel"]).then((r) => r.trim()),
  ]);

  const currentBranch = branchSummary.current;
  const tracking = status.tracking || null;

  // Detect in-progress operations via .git files
  const fs = await import("fs");
  const path = await import("path");
  const gitDir = path.join(repoRoot, ".git");
  const isMerging = fs.existsSync(path.join(gitDir, "MERGE_HEAD"));
  const isRebasing =
    fs.existsSync(path.join(gitDir, "rebase-merge")) ||
    fs.existsSync(path.join(gitDir, "rebase-apply"));
  const isCherryPicking = fs.existsSync(path.join(gitDir, "CHERRY_PICK_HEAD"));

  let headSha = "";
  try {
    headSha = (await git.revparse(["--short", "HEAD"])).trim();
  } catch {
    // No commits yet
  }

  return {
    repoRoot,
    branch: currentBranch,
    headSha,
    tracking,
    ahead: status.ahead,
    behind: status.behind,
    staged: parseFileChanges(
      status.files,
      (f) => f.index !== " " && f.index !== "?",
      (f) => f.index
    ),
    modified: parseFileChanges(
      status.files,
      (f) => f.working_dir !== " " && f.working_dir !== "?",
      (f) => f.working_dir
    ),
    untracked: status.not_added,
    conflicted: status.conflicted,
    stashCount: stashList.total,
    isMerging,
    isRebasing,
    isCherryPicking,
    timestamp: Date.now(),
  };
}

export function diffStates(prev: GitState, curr: GitState): StateDiff[] {
  const diffs: StateDiff[] = [];

  const simpleFields: (keyof GitState)[] = [
    "branch",
    "headSha",
    "tracking",
    "ahead",
    "behind",
    "stashCount",
    "isMerging",
    "isRebasing",
    "isCherryPicking",
  ];

  for (const field of simpleFields) {
    if (prev[field] !== curr[field]) {
      diffs.push({ field, old: prev[field], new: curr[field] });
    }
  }

  // Compare file lists
  const prevStagedPaths = prev.staged.map((f) => `${f.status}:${f.path}`).sort().join(",");
  const currStagedPaths = curr.staged.map((f) => `${f.status}:${f.path}`).sort().join(",");
  if (prevStagedPaths !== currStagedPaths) {
    diffs.push({ field: "staged", old: prev.staged, new: curr.staged });
  }

  const prevModifiedPaths = prev.modified.map((f) => `${f.status}:${f.path}`).sort().join(",");
  const currModifiedPaths = curr.modified.map((f) => `${f.status}:${f.path}`).sort().join(",");
  if (prevModifiedPaths !== currModifiedPaths) {
    diffs.push({ field: "modified", old: prev.modified, new: curr.modified });
  }

  const prevUntracked = [...prev.untracked].sort().join(",");
  const currUntracked = [...curr.untracked].sort().join(",");
  if (prevUntracked !== currUntracked) {
    diffs.push({ field: "untracked", old: prev.untracked, new: curr.untracked });
  }

  const prevConflicted = [...prev.conflicted].sort().join(",");
  const currConflicted = [...curr.conflicted].sort().join(",");
  if (prevConflicted !== currConflicted) {
    diffs.push({ field: "conflicted", old: prev.conflicted, new: curr.conflicted });
  }

  return diffs;
}

export async function getBranchDivergence(
  repoPath: string,
  branch: string,
  compareTo: string
): Promise<BranchDivergence> {
  const git = simpleGit(repoPath);

  // Find merge base
  let mergeBase: string;
  try {
    mergeBase = (await git.raw(["merge-base", compareTo, branch])).trim();
  } catch {
    // No common ancestor
    return {
      branch,
      compareTo,
      aheadCount: 0,
      behindCount: 0,
      aheadCommits: [],
      behindCommits: [],
    };
  }

  const [aheadLog, behindLog] = await Promise.all([
    git.log({ from: mergeBase, to: branch }),
    git.log({ from: mergeBase, to: compareTo }),
  ]);

  const mapCommits = (log: LogResult): CommitSummary[] =>
    log.all.map((c) => ({
      hash: c.hash.slice(0, 8),
      message: c.message,
      author: c.author_name,
      date: c.date,
    }));

  return {
    branch,
    compareTo,
    aheadCount: aheadLog.total,
    behindCount: behindLog.total,
    aheadCommits: mapCommits(aheadLog),
    behindCommits: mapCommits(behindLog),
  };
}

export async function getRecentLog(
  repoPath: string,
  maxCount: number = 15,
  branch?: string
): Promise<CommitSummary[]> {
  const git = simpleGit(repoPath);
  const options: Record<string, string | number | undefined> = {
    "--max-count": maxCount,
  };
  if (branch) {
    // Use from/to for branch-specific log
  }
  const log = branch
    ? await git.log({ maxCount, from: branch })
    : await git.log({ maxCount });
  return log.all.map((c) => ({
    hash: c.hash.slice(0, 8),
    message: c.message,
    author: c.author_name,
    date: c.date,
  }));
}

export async function getStashList(repoPath: string): Promise<CommitSummary[]> {
  const git = simpleGit(repoPath);
  const stashes = await git.stashList();
  return stashes.all.map((s) => ({
    hash: s.hash.slice(0, 8),
    message: s.message,
    author: s.author_name,
    date: s.date,
  }));
}

export async function getDiff(
  repoPath: string,
  staged: boolean = false,
  path?: string
): Promise<string> {
  const git = simpleGit(repoPath);
  const args = staged ? ["diff", "--cached"] : ["diff"];
  if (path) args.push("--", path);
  return git.raw(args);
}

export async function getAllBranches(repoPath: string): Promise<{
  current: string;
  local: string[];
  remote: string[];
  tracking: Record<string, string>;
}> {
  const git = simpleGit(repoPath);
  const branches = await git.branch(["-a", "-vv"]);
  const local: string[] = [];
  const remote: string[] = [];
  const tracking: Record<string, string> = {};

  for (const [name, info] of Object.entries(branches.branches)) {
    if (name.startsWith("remotes/")) {
      remote.push(name.replace("remotes/", ""));
    } else {
      local.push(name);
      // Extract tracking info from label
      const match = info.label?.match(/\[([^\]]+)\]/);
      if (match) {
        tracking[name] = match[1].split(":")[0].trim();
      }
    }
  }

  return { current: branches.current, local, remote, tracking };
}
