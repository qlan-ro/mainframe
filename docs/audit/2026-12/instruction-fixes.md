# Mainframe agent-instruction fixes (9 Dec 2026)

**Related PRs and patches** (status as of 12 Dec 2026)

- Repository part of items 1, 5, 6 and 7: [#1237](https://github.com/qlan-ro/mainframe/pull/1237) "Add agent house rules, keep instructions in AGENTS.md only, remove stale agent configuration", merged 11 Dec.
- [#1267](https://github.com/qlan-ro/mainframe/pull/1267) "docs: keep agent instructions in AGENTS.md only", merged 11 Dec, stacked on #1237: it later replaced the root and `packages/ui` `CLAUDE.md` files named below with `AGENTS.md`.
- Items 2, 3 and 4, and the memory and global parts of items 5 to 7: No PR. They changed files outside this repository (global agent instructions, agent definitions, memory notes), which are not kept here.
- No patches.

Status: finished. Six of the seven items are done. Item 3 is done except for one part I left for you, and the root checkout in item 7 is reported, not changed, as the brief asked.

Pull request: https://github.com/qlan-ro/mainframe/pull/1237 (branch `chore/agent-instruction-audit-fixes`, head `61be6d6f3`, five commits, open, not merged, CI not awaited). The worktree is removed: nothing was uncommitted or unpushed.

Backups of every file changed outside the repository: a local backup folder, `instruction-audit-20261209` (not kept in the repo; paths kept relative to `~`).

## The seven items

### 1. House rules moved into the repository: done

New file `docs/guides/agent-rules.md`, linked from `CLAUDE.md` under "Working in this repository". It holds the rules that until now lived only in the orchestrator's working files (`mf-run-1201-rules.md`, `mf-run-1201-review-rules.md`, `mf-run-1201-lane-driver.md`; not kept in the repo) and in memory:

- The installed app is off limits (port 31415, `~/.mainframe`, `/Applications/Mainframe.app`), with the isolated-instance commands that replace it.
- End-to-end tests run on GitHub, never locally.
- Test scope: touched tests only, one fail-first run, no mutation passes, reviews read the diff.
- Disk and machine load: no `CARGO_TARGET_DIR`, job limits, one worktree, delete your own `target`.
- Evidence and report format.

I left out every contested topic (nits, merging, rebase, waiting, models) and everything private. The repository is public.

Files: `docs/guides/agent-rules.md` (new), `CLAUDE.md`, `.changeset/agent-instruction-audit-fixes.md`. In PR #1237.

### 2. Review limits in the agent definitions: done

I appended a short "Limits" block to each file and changed nothing else in them.

- `~/.claude/agents/reviewer.md`: the severity bar (blocking means data loss, a realistic user-facing failure, a deadlock, a crash or a security issue; a source-traced interleaving with no realistic trigger is non-blocking at most), a cap of two review rounds (from round three the reviewer only verifies fixes and reports blocking defects), diff-only reading (no worktree, install or rebuild to read a diff; only touched tests), and stop after the report.
- `~/.claude/agents/core-dev.md` and `~/.claude/agents/ui-dev.md`: one task or fix round per context, a hand-off note when work is unfinished after one context summary or about 400K tokens, touched tests only with one fail-first run and no mutation passes, and stop after the report.

The severity bar, the two rounds, the diff-only rule, the fresh agent per round and the mutation ban are your rules of 28 Nov, as recorded in the memory note `feedback-lean-agent-rules.md`. The 400K figure is the audit's, not yours (see decisions).

I did not put a nits policy in these files, and I did not touch the pipeline skill, which still allows five rounds (see decisions).

Backups: `.claude/agents/reviewer.md`, `core-dev.md`, `ui-dev.md` under the backup folder.

### 3. One model-policy line in memory: done for memory, agent frontmatter left for you

Your most recent general statement on models in the Mainframe transcripts is 3 Dec, 23:52 UTC: "you can also start the queued batches now... you're free to use opus 5.5, sol, astra as you wish." Before it: 26 Nov "use opus 5.5 from now on or fable if very complex", 28 Nov "any further review, research, do it with codex... claude just for code changes", 29 Nov "for next tasks use gpt sol to implement", 2 Dec 04:43 UTC "use just codex sol from now on for any work". After 3 Dec you only picked a model for single tasks (Astra on 5 Dec, Fable on 5, 6 and 8 Dec). I searched all 299 Mainframe transcripts through 8 Dec, including messages you sent while an agent was mid-turn.

`MEMORY.md` now has one model line:

> Models: [the owner's] latest word, 2026-12-03 23:52 UTC, is "you're free to use opus 5.5, sol, astra as you wish". It replaced "use just codex sol from now on for any work" (2026-12-02). Fable is explicit opt-in. Never use Haiku.

"Fable is explicit opt-in. Never use Haiku." was already on that line and I kept it. I added no policy of my own.

Removed: the `MEMORY.md` entry "All delegated work on Codex Sol ... no Opus", and three lines in `index-preferences.md` ("Agent defaults = opus, not fable", "Delegated chats: Opus 5.5, Fable if very complex", "Subagent models: never Haiku; bulk/mechanical work → Codex (gpt-5.6-sol)").

The three notes behind those lines are no longer indexed. I kept the files, because each also holds something still useful (how to brief Codex, a fresh task per review), and marked each as superseded in its description and first line: `feedback-codex-for-reviews-research.md`, `feedback-delegation-models-opus-fable.md`, `feedback-agent-default-opus-not-fable.md`. In `feedback-lean-agent-rules.md` I removed three model statements ("Claude for code", "Reviews run on Codex", "Opus for Claude") and left the rules themselves alone.

Not changed: the `model:` lines in `reviewer.md` (opus), `core-dev.md` and `ui-dev.md` (sonnet). The audit counted agent frontmatter as one of the conflicting sources, but removing those lines would change which model every subagent runs on, and nothing you said covers that. They are a documented choice tied to the pipeline lane, which sets models itself (see decision 2).

Backups: the six memory files under `.claude/projects/<project>/memory/` in the backup folder.

### 4. One global source for Claude and Codex: done

`~/.claude/CLAUDE.md` is now the one file. `~/.codex/AGENTS.md` is a symlink to it, and `~/AGENTS.md` is deleted. Nothing provider-specific remained, so a symlink was enough.

I made the Claude file the real one because your home repository's `.gitignore` backs up `.claude/CLAUDE.md` and ignores `.codex/` and `~/AGENTS.md`. A symlink the other way round would have left the rules out of that backup.

The file was assembled by script from the three originals, section by section, so the carried text is unchanged. The three sections the Claude and Codex files shared were identical. What it holds:

- From both files: the skills location, issues and pull requests, product design artifacts, worktrees and build output.
- From the Codex file only: Security, Plan before changes, Quality (the contract rule, 300 lines per file and 50 per function, tests before commit, no leftovers, comments).
- From the Claude file only: the `gh pr comment --attach` line.
- From `~/AGENTS.md`: Identity and accounts, New projects, and "Never use Haiku".
- Writing, rescoped: "Apply the `unslop` skill to text a person will read: chat replies to me, commit messages, PR and issue descriptions, documentation, error messages, UI copy and comments. Skip it for output that only another agent or a program reads."

Not carried across, all from `~/AGENTS.md`:

- The model table (gpt-5.5, sonnet-5, opus-4.8, fable-5) and its "how to apply" list. It is one of the five conflicting model sources the audit named.
- The Codex plugin commands (`/codex:review`, `/codex:adversarial-review`, the review gate).
- The Writing rule that named `writing-clearly-and-concisely` and `documentation-templates`. Neither skill exists.

Load checks, both after the change:

- Codex: `codex debug prompt-input`, which prints what the model would see and calls no model, shows the new file from a directory outside `~` and from one under `~`. No trace of the old files.
- Claude Code: a fresh `claude -p` session from a neutral directory returned the new title, "Last updated: 2026-12-09" and all eleven section headings.

Backups: `.claude/CLAUDE.md`, `.codex/AGENTS.md` and `AGENTS.md` under the backup folder.

### 5. Docs that contradicted your rules: done

Repository part, in PR #1237:

- `docs/guides/development.md` listed `pnpm test:e2e` as an ordinary command. It now says agents run it on GitHub only and links the rule.
- `.github/pull_request_template.md` and `.agents/skills/mainframe-design-system/SKILL.md` asked for light and dark renders. They now ask for the light theme, and dark only when the change is about dark-theme colours. This follows your message of 6 Dec 05:56 UTC: "dont waste tokens on rendering both light/dark.. if something is off that's easy to tweak in colours at the end".
- `design/README.md` and `design/canvas/capture/README.md` said boards come from "the running app". They now say the capture tool starts its own app in mock mode and never touches the installed one, that an agent captures locally only when its brief allows it, and that an agent who cannot capture names the stale boards in the PR and does not edit board markup by hand.

Memory part: `project-daemon-refactor-coordination.md` told agents that all validation builds use a shared `CARGO_TARGET_DIR`. `docs/guides/rust-builds.md` forbids setting it, and the directory it named is gone. The note now describes that as history and states the current rule. Its index line says the refactor finished on 12 Oct (PR #812 merged). Backup: the same file under the backup folder's memory path.

### 6. Dead configuration removed: done

Repository part, in PR #1237:

- `.claude/settings.json` deleted. Its only content was one hook that matched `packages/app-tauri/src/(features|surfaces|components)/`. That path no longer exists, so the hook never fired. The file is gone, not emptied.
- `.agents/agents/design-conformance.md` and `.agents/agents/test-writer.md` deleted, with their links in `.claude/agents/`. The first reviewed a port that has shipped. The second was a generic agent that shadowed your fuller global `test-writer`.
- `.agents/skills/assistant-ui`, `radix-ui-design-system` and `release-downloads` deleted, with their links in `.claude/skills/` and the first two entries in `skills-lock.json`. Nothing in the repository referenced them.

Product code and tests still contain the strings `design-conformance` and `test-writer` as fixture data and as a setup-advisor suggestion. Those are unrelated to the removed files and I left them.

`unslop`: only the `description` line in `~/.agents/skills/unslop/SKILL.md` changed. It read "Cut AI tells from any writing. Must always apply." It now reads "Cut AI tells from text a person will read, such as replies to the user, PR and issue descriptions, documentation, commit messages and UI copy. Skip output that only another agent or a program reads." The body is untouched. Claude Code already lists the new description. Backup: `.agents/skills/unslop/SKILL.md` under the backup folder.

I removed no global skill.

### 7. Root checkout, memory run logs, `packages/ui/CLAUDE.md`: done, except the root checkout, which I only report

`packages/ui/CLAUDE.md` went from 21 KB to 7 KB. It keeps the rules: the assistant-ui boundary, one scroll writer, exact pins, no app-side message cache, feature-first layout, the two surfaces, shadcn, size limits, test ids, the `convert-acp-item` invariants and the facade contract. The history moved unchanged to `packages/ui/docs/implementation-notes.md`, under a list of details I found to be out of date (files that moved, `App.tsx`, the `tap` pin, the sentence saying mobile is broken). I dropped the "Definition of done" section, which named the removed agent and a tracker that was never in the tree, and the stale header about rebuilding `packages/app-electron`. The root `CLAUDE.md` now points at the package file, because Codex agents never load it by themselves. `docs/ARCHITECTURE.md` points at both files.

Three code comments point at `packages/ui/CLAUDE.md` for the 2026-08-15 Files-panel decision. The trimmed file keeps that decision and its date, so they still resolve.

`MEMORY.md` went from 8.3 KB to 4.6 KB. Seventeen dated entries (run logs, proposals, benchmarks, finished projects, from the October daemon refactor to the 6 Dec CI speedup) moved unchanged to a new `index-run-logs.md`, which `MEMORY.md` links once. Nothing was deleted. The scroll entry kept its rule in `MEMORY.md` ("`fix/scroll-jump` is closed to pushes; scroll follow-ups go on a new branch from main") and its long status moved with the logs. I left the nightly crate audit entry in `MEMORY.md` because the Nightly Code Audit automation reads and updates it.

## Root checkout (report only, nothing changed)

The root checkout is on `feat/automation-reuse-worktree-branch` at `76b2dab3d` (28 Oct). That branch was PR #880, merged on 6 Nov, and is gone from the remote. The checkout is 1 commit ahead of and 366 behind `origin/main`. Local `main` is at `851d61787` (18 Oct).

- The modified `.agents/skills/changelog-watch/scripts/fetch-delta.mjs` is behind `origin/main`, not ahead. It is an older, hand-applied form of two fixes that `origin/main` already has (#863 raw changelog, #881 thirty per page). `origin/main` also refuses to slice when no sections parse. Nothing in the local edit is missing from `main`.
- Untracked `DESIGN.md`, `PRODUCT.md` and `.impeccable/design.json` are older drafts of files that `origin/main` now tracks. Git would refuse to check out `main` over them.
- The other 22 files in `.impeccable/` and two research documents exist nowhere else in git or in any worktree: `docs/research/2026-10-09-t3code-agent-instructions-and-mcp-tools.md` and `docs/research/2026-11-23-antigravity-composer-teardown.md`. Updating the checkout carelessly would not delete them, but they have no backup.
- Both enabled automations run from this checkout. Claude Changelog Watch uses the locally patched, older skill. Nightly Code Audit branches from the stale local `main`, so it audits code from 18 Oct.

## Verification

A fresh Opus subagent checked the result independently and read-only. It confirmed:

- Every link and anchor in the ten edited or new repository docs resolves, and every script, workflow, pnpm script, source path and exported symbol they name exists.
- No symlink dangles in the repository's `.claude` and `.agents`, or in `~/.claude/skills`, `~/.codex/skills`, `~/.claude/agents` and the two `templates` links.
- `~/.claude/settings.json` and `skills-lock.json` are valid JSON. The repository's `.claude/settings.json` is absent, as intended.
- Nothing in the repository refers to a removed file, apart from fixture strings in product code and tests.
- The three agent files differ from their backups only by the appended block, and their frontmatter parses. `unslop` differs by its description line only.
- Every line of the old `MEMORY.md` is in the new `MEMORY.md` or in `index-run-logs.md`, apart from the four deliberate changes. All memory links resolve.
- Nothing is staged in the home repository. The root checkout is still on its branch at `76b2dab3d`.

It found one error: `packages/ui/CLAUDE.md` named a `surfaces/` folder that no longer exists. The line predates my edit. I fixed it in a fifth commit on the PR.

Checks I ran on the repository: `node design/tools/check.mjs --base origin/main` (passes), `node --test .github/scripts/ci-areas.test.mjs` (24 pass), Prettier on the edited Markdown (clean). No code changed, so I ran no unit tests, and no e2e.

## Decisions for you to confirm

1. **The model line.** `MEMORY.md` now quotes your 3 Dec sentence as the standing policy. Confirm that it is, and that "Fable is explicit opt-in" still holds. You have picked Fable for single tasks four times since.
2. **Agent default models.** The audit counted agent frontmatter as one of the five conflicting model sources. I left it: `reviewer` on Opus, `core-dev` and `ui-dev` on Sonnet. The `ui-dev` file documents Sonnet as a deliberate choice from 14 Aug, and the pipeline lane overrides it per dispatch. The audit found 28 subagents that launched with no model and ran on Sonnet while your notes said Opus. Your options: keep it and have callers pass the model, set the defaults to Opus, or remove the line so agents inherit the caller's model. The last one would put them on Fable whenever the caller is on Fable.
3. **Review rounds in the pipeline skill.** `reviewer.md` now caps a change at two rounds. The pipeline skill still allows five (`MAX_REVIEW_ROUNDS = 5` in `todo-lane.js`, "budget 5" in `review/GUIDE.md`). Other projects use that skill and the audit did not name it, so I left it. Say if you want it lowered.
4. **The 400K hand-off figure** in `core-dev.md` and `ui-dev.md` is the audit's number for when child contexts got expensive. You never stated one.
5. **Nits.** On 28 Nov you accepted "nits go to follow-ups". On 29 Nov you wrote "tackle 552, 553, 554, don't leave any followups behind", and the global file says "No leftovers". Both remain where they were: the memory note says follow-ups, the global file says fix in the same pass. The new repository rules and the agent files say nothing about nits.
6. **Rebase.** The `merging-pr-queue` skill rebases each PR. The run briefs said "merge, don't rebase, never force-push". I found no message from you that settles it. Nothing changed.
7. **Waiting.** Mainframe's own prompt says to default to async. The lane driver said to wait and never end the turn. Unsettled, nothing changed.
8. **Size limits.** The global file and the repository's `CONTRIBUTING.md` both say 300 lines per file and 50 per function. The repository gate enforces file length for Rust only. I left both. Either the rule or the gate should move.
9. **Board capture.** You said "run e2e on github, not here" on 25 Nov, and agents applied it to board captures too. But the Design check is required, the GitHub capture workflow is off (`DESIGN_DRIFT_ENABLED` is not set), and you rejected hand-drawn boards on 10 Nov. So a visible UI change cannot pass without a local capture. The docs now say an agent captures locally only when its brief allows it. Decide whether to allow single-area local captures by default or to turn the GitHub capture on.
10. **What the single global file changes.** Claude sessions now get four sections they did not have: Security, Plan before changes, Quality and Writing. They will print a short plan before editing and apply the 300/50 limits everywhere. Codex gets the `gh --attach` line. "Never use Haiku" is now global.
11. **The global Writing rule.** The brief said to change the `unslop` scope in its description only. The Codex file also said "apply to everything written, including agent output", which would have cancelled the change for Codex. I rescoped that sentence when building the single file.
12. **Dropped from `~/AGENTS.md`.** Besides the stale table, three ideas went with it: standing permission to redo work on a smarter model, "anything user-facing needs taste ≥ 7", and the Codex plugin commands. Say if any should come back in current terms.
13. **`.claude/settings.json` is deleted, not emptied.** It held only the dead hook.
14. **The root checkout.** See the section above. My suggestion: commit or copy out the two research documents and `.impeccable/`, discard the local `fetch-delta.mjs` edit and the three stale drafts, then put the checkout on `main` and fast-forward local `main`. Until then both automations run on October code.

Settled by your own words, so no decision is needed:

- **Merging.** 5 Dec 04:56 UTC, "merge them as you create, don't leave them for me", and 08:53, "if they had previous checks all green and there are no conflict s just merge it bypassing checks". Memory already says this. The "never merge" lines were in working files that no longer steer anything.
- **Themes.** 6 Dec 05:56 UTC, quoted under item 5. Applied in the repository docs.
- **Issues.** The global rule already defers to the project's own conventions.
- **Memory.** Resolved by moving the run logs (item 7).

Two things I noticed and did not touch: `CONTRIBUTING.md` still says mobile is a git submodule, and Claude Code warned that your sign-in ends between 13 and 16 Dec, which will stop the unattended automations unless you run `claude auth login` or `claude setup-token` first.

## How to undo the changes outside the repository

Every original is in the backup folder under its path relative to `~`. Git cannot undo these: the files are untracked or ignored in the home repository. I staged and committed nothing there.

```sh
BK=<backup folder>/instruction-audit-20261209
M=.claude/projects/<project>/memory

# Item 4. Remove the symlink first, or the copy writes through it into CLAUDE.md.
rm ~/.codex/AGENTS.md
cp -p $BK/.codex/AGENTS.md ~/.codex/AGENTS.md
cp -p $BK/.claude/CLAUDE.md ~/.claude/CLAUDE.md
cp -p $BK/AGENTS.md ~/AGENTS.md

# Item 2
cp -p $BK/.claude/agents/reviewer.md $BK/.claude/agents/core-dev.md $BK/.claude/agents/ui-dev.md ~/.claude/agents/

# Item 6
cp -p $BK/.agents/skills/unslop/SKILL.md ~/.agents/skills/unslop/SKILL.md

# Items 3, 5 and 7 (memory). index-run-logs.md is the only file I created.
cp -p $BK/$M/*.md ~/$M/
rm ~/$M/index-run-logs.md
```

Files changed outside the repository, all backed up:

- `~/.claude/CLAUDE.md` (rewritten), `~/.codex/AGENTS.md` (now a symlink), `~/AGENTS.md` (deleted)
- `~/.claude/agents/reviewer.md`, `core-dev.md`, `ui-dev.md`
- `~/.agents/skills/unslop/SKILL.md`
- In the Mainframe memory folder: `MEMORY.md`, `index-preferences.md`, `feedback-codex-for-reviews-research.md`, `feedback-delegation-models-opus-fable.md`, `feedback-agent-default-opus-not-fable.md`, `feedback-lean-agent-rules.md`, `project-daemon-refactor-coordination.md`, and the new `index-run-logs.md`

To undo the repository part, close PR #1237.
