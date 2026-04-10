---
name: divergence
description: Analyze branch divergence — compare current branch against main/master or a specified branch, showing commits ahead/behind with details
user_invocable: true
args: "[compare_to_branch]"
---

Analyze how the current branch has diverged from another branch.

**Arguments:**
- `$ARGUMENTS` — optional branch name to compare against (defaults to `main`, falls back to `master`)

Use the `git_divergence` MCP tool from the git-monitor server. Pass the current branch and the comparison branch. Present results clearly, highlighting:
- Number of commits ahead and behind
- The actual commits unique to each side
- Whether a merge/rebase would be needed

If the git-monitor MCP tools are not available, use Bash to run:
```bash
git merge-base <compare_to> HEAD
git log --oneline <merge_base>..HEAD
git log --oneline <merge_base>..<compare_to>
```
