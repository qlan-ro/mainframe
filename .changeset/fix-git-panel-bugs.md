---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-ui": patch
---

Fix nine Git bugs. Pushing a branch created from a remote branch such as `origin/main` sends its commits to a remote branch of its own name instead of onto `main`, and the message names the branch that received them. The first push of a branch sets its upstream, so Pull works and unpushed commits are counted. A push goes to the branch's configured push remote, `remote.pushDefault` or tracked remote, so a pull request checked out from a fork's URL is pushed to that fork and not to origin. Git errors leave out credentials from remote URLs. Renaming a pushed branch drops its upstream of the old name. Commits leave linked worktrees out, refuse files with unresolved conflicts and name them, and say when the only changes are inside a submodule. The Branch scope in Review compares with the repository's real default branch, on origin or locally, whichever is closer, and ignores a default branch that origin has since renamed. New files in a repository without commits show their line counts. When git refuses to abort a merge or rebase, the dialog stays open and shows the reason. A changed submodule shows the commits it moved between.
