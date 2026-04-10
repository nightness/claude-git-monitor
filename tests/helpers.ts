import { simpleGit } from "simple-git";
import fs from "fs";
import path from "path";
import os from "os";

/**
 * Create a temporary git repo for testing.
 * Returns the repo path and a cleanup function.
 */
export async function createTempRepo(): Promise<{
  repoPath: string;
  cleanup: () => void;
}> {
  const repoPath = fs.mkdtempSync(path.join(os.tmpdir(), "git-monitor-test-"));
  const git = simpleGit(repoPath);
  await git.init();
  await git.addConfig("user.email", "test@test.com");
  await git.addConfig("user.name", "Test User");

  return {
    repoPath,
    cleanup: () => {
      fs.rmSync(repoPath, { recursive: true, force: true });
    },
  };
}

/**
 * Write a file in the repo and optionally stage/commit it.
 */
export async function writeFile(
  repoPath: string,
  filePath: string,
  content: string,
  options?: { stage?: boolean; commit?: string }
): Promise<void> {
  const fullPath = path.join(repoPath, filePath);
  const dir = path.dirname(fullPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(fullPath, content);

  if (options?.stage || options?.commit) {
    const git = simpleGit(repoPath);
    await git.add(filePath);
    if (options.commit) {
      await git.commit(options.commit);
    }
  }
}
