import { watch, type FSWatcher } from "chokidar";
import { captureGitState, diffStates, type GitState, type StateDiff } from "./git-state.js";
import path from "path";

export type StateChangeCallback = (diffs: StateDiff[], prev: GitState, curr: GitState) => void;

export class GitWatcher {
  private watcher: FSWatcher | null = null;
  private workTreeWatcher: FSWatcher | null = null;
  private currentState: GitState | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped: boolean = false;
  private callbacks: StateChangeCallback[] = [];
  private repoPath: string;
  private gitDir: string;
  private debounceMs: number;

  constructor(repoPath: string, debounceMs: number = 500) {
    this.repoPath = repoPath;
    this.gitDir = path.join(repoPath, ".git");
    this.debounceMs = debounceMs;
  }

  onChange(callback: StateChangeCallback): void {
    this.callbacks.push(callback);
  }

  getCurrentState(): GitState | null {
    return this.currentState;
  }

  async start(): Promise<GitState> {
    this.stopped = false;

    // Capture initial state
    this.currentState = await captureGitState(this.repoPath);

    // Watch .git directory for changes — this captures all git operations
    // Key files: HEAD (branch switch), index (staging), refs/ (commits, tags),
    // MERGE_HEAD, rebase-merge/, CHERRY_PICK_HEAD, stash
    this.watcher = watch(this.gitDir, {
      ignored: [
        "**/objects/**", // Too noisy — large binary blobs
        "**/logs/**", // Reflogs, not needed for state
        "**/COMMIT_EDITMSG", // Editor temp file
      ],
      ignoreInitial: true,
      depth: 3,
      persistent: true,
      // Use polling as fallback for network filesystems
      usePolling: false,
      awaitWriteFinish: {
        stabilityThreshold: 200,
        pollInterval: 100,
      },
    });

    this.watcher.on("all", (_event, _filePath) => {
      this.scheduleRefresh();
    });

    // Also watch working tree for unstaged/untracked changes
    this.workTreeWatcher = watch(this.repoPath, {
      ignored: [
        "**/.git/**",
        "**/node_modules/**",
        "**/dist/**",
        "**/.next/**",
        "**/target/**",
        "**/__pycache__/**",
        "**/venv/**",
        "**/.venv/**",
      ],
      ignoreInitial: true,
      depth: 5,
      persistent: true,
      usePolling: false,
    });

    this.workTreeWatcher.on("all", (_event, _filePath) => {
      this.scheduleRefresh();
    });

    return this.currentState;
  }

  private scheduleRefresh(): void {
    if (this.stopped) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      if (!this.stopped) this.refresh();
    }, this.debounceMs);
  }

  async refresh(): Promise<{ diffs: StateDiff[]; state: GitState }> {
    if (this.stopped) {
      return { diffs: [], state: this.currentState! };
    }
    const prev = this.currentState;
    const curr = await captureGitState(this.repoPath);
    this.currentState = curr;

    const diffs = prev ? diffStates(prev, curr) : [];

    if (diffs.length > 0) {
      for (const cb of this.callbacks) {
        try {
          cb(diffs, prev!, curr);
        } catch (e) {
          // Don't let callback errors crash the watcher
          console.error("Watcher callback error:", e);
        }
      }
    }

    return { diffs, state: curr };
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    if (this.workTreeWatcher) {
      await this.workTreeWatcher.close();
      this.workTreeWatcher = null;
    }
  }
}
