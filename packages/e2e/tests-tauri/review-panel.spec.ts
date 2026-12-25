/**
 * §review-panel — the Cmd+Shift+R Review changes modal.
 *
 * Cluster D, spec #28 of docs/plans/2026-07-03-tauri-e2e-test-plan.md.
 *
 * Source read: packages/ui/src/features/review/{ReviewPanel,ReviewPanelHeader,
 * ReviewFileTree,ReviewDiffPane,ReviewFileToolbar,ReviewDiffView,ReviewCommitRail,
 * use-review-data,git-status-to-files}.tsx, features/editor/CmDiffEditor.tsx,
 * features/chat/messages/{UserMessage,ReviewCommentCard}.tsx,
 * features/chat/view-model/parse-review-comment.ts, lib/editor/format-line-comment.ts,
 * store/{overlays,intent-subscriber}.ts, app/use-global-overlay-hotkeys.ts,
 * lib/git-status-kind.ts, packages/core/src/server/routes/types.ts (getEffectivePath),
 * packages/core/src/git/git-service.ts (workingStat/commitAll).
 *
 * Entry point + worktree note: the Review entry point lives in the session
 * panel's Changes row now (ChatCardHeader and its own Review button are gone
 * with the shell redesign — see title-bar.spec.ts, which carries no
 * replacement describe for that gating; the session panel's own worktree
 * gating is session-panel.spec.ts's territory). The global `⌘⇧R` hotkey
 * (`use-global-overlay-hotkeys.ts`)
 * bypasses that button entirely and always opens the panel. `useReviewData`
 * only needs a `projectId`; the daemon's `getEffectivePath(ctx, projectId,
 * chatId)` (routes/types.ts:57) falls back to the *project's own path* whenever
 * the chat has no `worktreePath` — so a plain chat on the project's own dirty
 * git repo is sufficient. Every scenario below uses `⌘⇧R` on a non-worktree chat.
 *
 * Fixture: `dirtyRepo()` commits the project's default files (CLAUDE.md,
 * index.ts) as a clean baseline, then makes exactly 3 changes: two pure-append
 * modifications (+1/-0 each, so stat/diff assertions never depend on git's
 * line-rewrite heuristics) and one untracked 3-line addition. This yields a
 * deterministic +5/-0 across 3 files every run.
 *
 * Change scopes: the modal's header carries the Session · Uncommitted · Branch
 * switcher (T3.7), which absorbed the three scopes the Inspector's deleted
 * Changes panel used to offer (`changes-mode-*`, files-tree.spec.ts). It is the
 * modal's only data-source control — it drives `useWorkingChanges`, which owns all
 * three fetches. See the dedicated describe at the bottom of this file.
 *
 * Testid reference (verified against source):
 *   review-modal                 — Dialog content root
 *   review-close                 — header "X" button
 *   review-scope-<session|uncommitted|branch> — ReviewScopeSwitcher segments. Radix
 *                                  `TabsTrigger`, so the selected one carries
 *                                  data-state="active" + aria-selected — NOT the
 *                                  aria-pressed the retired changes-mode buttons used
 *   review-scope-compare-line    — "feat/x ↔ main · <sha>" chip; `branch` scope only,
 *                                  and only once both ends resolve (review-scope-view.ts)
 *   review-branch-badge          — header branch chip (rendered when there is no
 *                                  compare line and branch != null)
 *   review-file-counts           — header "{n} files · +A −D"; the "· +A −D" half is
 *                                  `uncommitted`-only (scopeHeaderView.showTotals)
 *   review-viewed-counter        — header "{viewed}/{total} viewed"
 *   review-file-row-<path>       — ReviewFileTree row (click to select)
 *   review-file-stat-<path>      — per-file 5-square +/- meter
 *   review-file-tree-empty       — empty state (not exercised — fixture always dirties)
 *   review-open-in-workspace     — toolbar "Open in workspace"
 *   review-viewed-toggle         — toolbar Viewed checkbox (aria-pressed)
 *   editor-diff                  — CmDiffEditor (MergeView) host
 *   editor-comment-widget-*      — the note card, shared with the editor and the Diff tab
 *   editor-submit-review(-btn)   — the bar that sends every note. An open Diff tab can
 *                                  show its own behind the modal, so scope to review-modal
 *   review-notes-hint            — how to add a comment, while there is none
 *   review-notes-apart           — notes whose line changed or is gone, or whose file is
 *                                  not listed
 *   review-commit-input          — commit message textarea
 *   review-commit-suggestion-<word> — prefix chip (feat/fix/refactor/chore/docs)
 *   review-commit-unviewed-warning  — "{n} files not viewed"
 *   review-commit-submit         — Commit button (disabled until message + fileCount>0, or a merge
 *                                  that changes no files); "Continue rebase" while one is stopped
 *   review-commit-hint           — what a stopped rebase or a merge without files will do
 *   review-rebase-stopped        — the files of the next conflict the rebase stopped at
 *   review-commit-cancel         — Cancel button (pre-commit)
 *   review-commit-done           — "Done" button (post-commit success state)
 *   review-commit-error          — commit failure message
 *   chat-user-review-comment     — the parsed review-comment message card
 *   chat-user-review-comment-L<n> — a single comment section within that card
 *   WORKSPACE.strip + [role="tab"] — the workspace pane's tab strip and its pills
 *                                  (open-in-workspace target; see helpers/tauri/testids.ts —
 *                                  a strip is keyed by pane id since the Files+Run merge)
 *
 * Selected/viewed file rows carry no ARIA state (ReviewFileTree renders plain
 * `<button>`s), so the selection tint is asserted by class: `bg-chrome-selected`.
 */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import { appendFileSync, writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { WORKSPACE } from '../helpers/tauri/testids.js';

// ── git helpers (test-process only; array-arg execFileSync, no shell) ─────────

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

function gitCommit(cwd: string, message: string): void {
  git(cwd, ['-c', 'user.email=e2e@mainframe.test', '-c', 'user.name=Mainframe E2E', 'commit', '-m', message]);
}

/**
 * Deterministically dirty a freshly-seeded project repo with exactly 3 changed
 * files. `createTauriProject` already wrote CLAUDE.md + index.ts (untracked) —
 * commit them first so the appends below land as "M" changes (not "A"), then
 * append one new line to each (pure additions, no deletions) and add one
 * untracked 3-line file. Totals: 3 files, +5/-0.
 */
function dirtyRepo(dir: string): void {
  git(dir, ['add', '-A']);
  gitCommit(dir, 'baseline');

  appendFileSync(path.join(dir, 'index.ts'), 'export const farewell = "bye";\n');
  appendFileSync(path.join(dir, 'CLAUDE.md'), 'E2E dirty marker line.\n');
  writeFileSync(path.join(dir, 'new-file.ts'), 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n');
}

const EXPECTED_FILES = ['CLAUDE.md', 'index.ts', 'new-file.ts'];

async function openReview(page: import('@playwright/test').Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+Shift+R');
  await expect(page.getByTestId('review-modal')).toBeVisible({ timeout: 10_000 });
}

// ─── Layout, file list, diff, viewed toggle, open-in-workspace ────────────────
//
// One shared fixture; tests run sequentially and build on each other's
// selection state (matches the chaining style already used by editor.spec.ts
// and files-tree.spec.ts). No AI turn is involved — no recording needed.

test.describe('§review-panel — layout, files, diff, viewed toggle', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    dirtyRepo(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('⌘⇧R opens a 3-column modal with correct file rows/stats and the first file auto-selected', async () => {
    const { page } = app;
    await openReview(page);

    await expect(page.getByTestId('review-branch-badge')).toHaveText(/main/);

    const countsText = (await page.getByTestId('review-file-counts').textContent()) ?? '';
    expect(countsText).toContain('3 files');
    expect(countsText).toContain('+5');
    expect(countsText).toContain('−0'); // − 0 deletions (U+2212 minus sign)

    for (const file of EXPECTED_FILES) {
      await expect(page.getByTestId(`review-file-row-${file}`)).toBeVisible();
      await expect(page.getByTestId(`review-file-stat-${file}`)).toBeVisible();
    }
    await expect(page.locator('[data-testid^="review-file-row-"]')).toHaveCount(3);

    // Auto-select: whichever file rendered first in the list carries the
    // selection tint, and its diff loads into the center pane.
    const firstRow = page.locator('[data-testid^="review-file-row-"]').first();
    await expect(firstRow).toHaveClass(/bg-chrome-selected/);
    await expect(page.getByTestId('review-viewed-toggle')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('review-viewed-counter')).toHaveText(/0\/3 viewed/);

    // Diff renders side-by-side (CmDiffEditor / MergeView: two `.cm-content` panes).
    const diffRoot = page.getByTestId('editor-diff');
    await expect(diffRoot).toBeVisible({ timeout: 10_000 });
    await expect(diffRoot.locator('.cm-content')).toHaveCount(2);
  });

  test('clicking a file row selects it and swaps the diff to that file', async () => {
    const { page } = app;
    await page.getByTestId('review-file-row-index.ts').click();
    await expect(page.getByTestId('review-file-row-index.ts')).toHaveClass(/bg-chrome-selected/);
    await expect(page.getByTestId('review-file-row-CLAUDE.md')).not.toHaveClass(/bg-chrome-selected/);

    const diffRoot = page.getByTestId('editor-diff');
    const modifiedPane = diffRoot.locator('.cm-content').nth(1);
    await expect(modifiedPane).toContainText('farewell', { timeout: 10_000 });
  });

  test('the Viewed toggle marks the file viewed and advances the header progress counter', async () => {
    const { page } = app;
    // index.ts is selected from the previous test.
    const toggle = page.getByTestId('review-viewed-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('review-viewed-counter')).toHaveText(/1\/3 viewed/);

    // The filename gets a strikethrough as soon as it's viewed, even while
    // still selected (ReviewFileTree.tsx: line-through is unconditional on
    // `isViewed`; the opacity dim below is conditional on `!isSelected`).
    const indexRow = page.getByTestId('review-file-row-index.ts');
    await expect(indexRow.locator('span.line-through')).toHaveCount(1);

    // Selecting a different file drops the tint from index.ts, revealing the
    // "viewed but not active" dimmed treatment.
    await page.getByTestId('review-file-row-new-file.ts').click();
    await expect(indexRow).toHaveClass(/opacity-55/);
  });

  test('Open in workspace closes the modal and opens the file in the workspace', async () => {
    const { page } = app;
    // new-file.ts is selected from the previous test.
    await page.getByTestId('review-open-in-workspace').click();
    await expect(page.getByTestId('review-modal')).toHaveCount(0);

    const tab = page.locator(`${WORKSPACE.strip} [role="tab"]`).filter({ hasText: 'new-file.ts' });
    await expect(tab).toBeVisible({ timeout: 10_000 });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  });
});

// ─── Notes on diff lines → one message to the chat ────────────────────────────
//
// The send goes through the chat controller, as a composer send does, so it
// needs a live chat and, when E2E_MODE=mock, a recording. `thread` is reused:
// replay is positional, and this test never inspects the assistant's reply,
// only that the user turn it produces renders.

test.describe('§review-panel — comment to chat', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);
    dirtyRepo(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('notes stay on their lines across a close, then go to the chat in one ReviewCommentCard', async () => {
    const { page } = app;
    const modal = page.getByTestId('review-modal');
    const markers = modal.locator('.cm-comment-gutter-marker');
    const input = modal.getByTestId('editor-comment-widget-input');
    await openReview(page);

    await modal.getByTestId('review-file-row-index.ts').click();
    await expect(modal.locator('.cm-content').nth(1)).toContainText('farewell', { timeout: 10_000 });

    // Line 2 is the appended line (`export const farewell = "bye";` — see dirtyRepo()).
    // The add button shows only on hover, but is always in the gutter.
    await modal.locator('.cm-comment-gutter-add').nth(1).click();
    await input.fill('Should this be a template literal?');
    await modal.getByTestId('editor-comment-widget-save').click();
    await modal.locator('.cm-comment-gutter-add').nth(0).click();
    await input.fill('Keep this one as it is.');
    await modal.getByTestId('editor-comment-widget-save').click();
    await expect(markers).toHaveCount(2);

    await page.getByTestId('review-close').click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('chat-user-review-comment')).toHaveCount(0);

    await openReview(page);
    await modal.getByTestId('review-file-row-index.ts').click();
    await expect(markers).toHaveCount(2, { timeout: 10_000 });
    await expect(modal.getByTestId('editor-submit-review')).toContainText('2 comments');
    await modal.getByTestId('editor-submit-review-btn').click();
    await expect(modal.getByTestId('editor-submit-review')).toHaveCount(0, { timeout: 15_000 });
    await expect(markers).toHaveCount(0);

    await page.getByTestId('review-close').click();
    await expect(modal).toHaveCount(0);

    const card = page.getByTestId('chat-user-review-comment');
    await expect(card).toHaveCount(1, { timeout: 15_000 });
    await expect(card).toContainText('index.ts');
    await expect(page.getByTestId('chat-user-review-comment-L1')).toContainText('Keep this one as it is.');
    await expect(page.getByTestId('chat-user-review-comment-L2')).toContainText('Should this be a template literal?');
  });
});

// ─── Commit rail ───────────────────────────────────────────────────────────────

test.describe('§review-panel — commit rail', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    dirtyRepo(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
    await openReview(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('submit is disabled until a commit message is entered', async () => {
    const { page } = app;
    await expect(page.getByTestId('review-commit-submit')).toBeDisabled();
  });

  test('a suggestion chip prefixes the commit message and enables submit', async () => {
    const { page } = app;
    await page.getByTestId('review-commit-suggestion-feat').click();
    await expect(page.getByTestId('review-commit-input')).toHaveValue('feat: ');
    await expect(page.getByTestId('review-commit-submit')).toBeEnabled();
  });

  test('unviewed files are flagged before commit', async () => {
    const { page } = app;
    // None of the 3 changed files have been marked Viewed in this describe.
    await expect(page.getByTestId('review-commit-unviewed-warning')).toContainText('3 files not viewed');
  });

  test('committing stages and commits every changed file, showing the done state', async () => {
    const { page } = app;
    await page.getByTestId('review-commit-input').fill('e2e: dirty-repo review commit');
    await page.getByTestId('review-commit-submit').click();
    await expect(page.getByTestId('review-commit-done')).toBeVisible({ timeout: 15_000 });

    // commitAll stages every changed file (git add -A + commit) — the
    // repository must be fully clean afterward.
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: project.projectPath }).toString();
    expect(status.trim()).toBe('');
  });

  test('the Done button closes the review modal', async () => {
    const { page } = app;
    await page.getByTestId('review-commit-done').click();
    await expect(page.getByTestId('review-modal')).toHaveCount(0);
  });
});

// ─── Close controls (Cancel / header X / Escape) ──────────────────────────────

test.describe('§review-panel — close controls', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    dirtyRepo(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the commit rail Cancel button closes the panel', async () => {
    const { page } = app;
    await openReview(page);
    await page.getByTestId('review-commit-cancel').click();
    await expect(page.getByTestId('review-modal')).toHaveCount(0);
  });

  test('the header close button closes the panel', async () => {
    const { page } = app;
    await openReview(page);
    await page.getByTestId('review-close').click();
    await expect(page.getByTestId('review-modal')).toHaveCount(0);
  });

  test('Escape closes the panel', async () => {
    const { page } = app;
    await openReview(page);
    // Escape can land before Radix has attached the dialog's own keydown listener —
    // the panel is still animating in — and a swallowed press leaves it up. Retry the
    // press until the panel is actually gone rather than pressing once and hoping.
    await expect(async () => {
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('review-modal')).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 10_000, intervals: [300, 700, 1_500] });
  });
});

// ─── Change-scope switcher (Session · Uncommitted · Branch) ───────────────────
//
// This is where the Inspector Changes panel's `changes-mode-*` coverage landed.
// Its own project, on a FEATURE branch: `compute_branch_diffs` (routes/git.rs)
// returns `baseBranch: null` whenever the current branch IS the detected base, so
// the `main`-only fixture the other describes use could never render a comparison
// line. One commit on the branch also gives `branch` scope a non-empty file set,
// which is what proves the "no +/− totals" claim (an empty set would prove nothing).

test.describe('§review-panel — change scopes', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    const dir = project.projectPath;

    git(dir, ['add', '-A']);
    gitCommit(dir, 'baseline');
    git(dir, ['checkout', '-b', 'feature/e2e-scopes']);
    writeFileSync(path.join(dir, 'branch-only.ts'), 'export const onlyOnBranch = true;\n');
    git(dir, ['add', '-A']);
    gitCommit(dir, 'add branch-only file');
    // Uncommitted work on top of that commit, so the two scopes report different sets.
    appendFileSync(path.join(dir, 'index.ts'), 'export const farewell = "bye";\n');

    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the modal opens on Uncommitted, listing the dirty file with +/- totals', async () => {
    const { page } = app;
    await openReview(page);

    await expect(page.getByTestId('review-scope-uncommitted')).toHaveAttribute('data-state', 'active');
    await expect(page.getByTestId('review-scope-session')).toHaveAttribute('data-state', 'inactive');
    await expect(page.getByTestId('review-scope-branch')).toHaveAttribute('data-state', 'inactive');

    await expect(page.getByTestId('review-file-row-index.ts')).toBeVisible({ timeout: 10_000 });
    // branch-only.ts is committed — it is not an uncommitted change.
    await expect(page.getByTestId('review-file-row-branch-only.ts')).toHaveCount(0);

    const counts = (await page.getByTestId('review-file-counts').textContent()) ?? '';
    expect(counts).toContain('1 file');
    expect(counts).toContain('+1');
    expect(counts).toContain('−0'); // U+2212 minus sign
    // Only this scope describes one branch's working tree, so it gets the plain chip.
    await expect(page.getByTestId('review-branch-badge')).toHaveText(/feature\/e2e-scopes/);
    await expect(page.getByTestId('review-scope-compare-line')).toHaveCount(0);
  });

  test('Branch scope swaps in the comparison line and lists the branch commit without totals', async () => {
    const { page } = app;
    await page.getByTestId('review-scope-branch').click();
    await expect(page.getByTestId('review-scope-branch')).toHaveAttribute('data-state', 'active');

    // "feature/e2e-scopes ↔ main · <short sha>" — the badge that replaces the plain
    // branch chip, because repeating the branch beside it would say it twice.
    const compare = page.getByTestId('review-scope-compare-line');
    await expect(compare).toBeVisible({ timeout: 10_000 });
    await expect(compare).toContainText('feature/e2e-scopes');
    await expect(compare).toContainText('main');
    await expect(page.getByTestId('review-branch-badge')).toHaveCount(0);

    await expect(page.getByTestId('review-file-row-branch-only.ts')).toBeVisible({ timeout: 10_000 });

    // The daemon reports no per-file stat for this scope, so the header must NOT
    // fabricate "+0 −0" — that would claim there is nothing to review.
    const counts = (await page.getByTestId('review-file-counts').textContent()) ?? '';
    expect(counts).toContain('1 file');
    expect(counts).not.toContain('+');
    expect(counts).not.toContain('−');
  });

  test('Session scope lists no files under mock-cli and still reports no totals', async () => {
    const { page } = app;
    await page.getByTestId('review-scope-session').click();
    await expect(page.getByTestId('review-scope-session')).toHaveAttribute('data-state', 'active');

    // No agent turn ran in this chat, so `GET /chats/:id/files` resolves empty.
    await expect(page.getByTestId('review-file-tree-empty')).toBeVisible({ timeout: 10_000 });
    const counts = (await page.getByTestId('review-file-counts').textContent()) ?? '';
    expect(counts).toContain('0 files');
    expect(counts).not.toContain('+');
    expect(counts).not.toContain('−');
  });

  test('returning to Uncommitted restores its file set and totals', async () => {
    const { page } = app;
    await page.getByTestId('review-scope-uncommitted').click();
    await expect(page.getByTestId('review-file-row-index.ts')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('review-file-counts')).toContainText('+1');
  });
});
