---
---

The pre-push signature check now skips commits that are already on a remote branch (for example `main`, brought in by merging it), so an unsigned commit on `main` no longer blocks pushing a feature branch, and the hook no longer offers to rewrite those commits. It also refuses to auto-sign when a merge commit follows the unsigned commit, since the rebase would flatten the merge.
