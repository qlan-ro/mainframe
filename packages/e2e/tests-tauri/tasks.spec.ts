/**
 * §tasks — the board, the sidebar's list, quick add, the edit form, the session
 * panel's Tasks section, filters and order. Tasks live in the daemon's REST and
 * a store, so no agent turn is needed.
 *
 * The window is wide so the session panel docks beside the chat: floating, it
 * closes on the first click elsewhere.
 *
 * A task's number is issued per project and never reused, so the tests below
 * share numbers 1 to 6 and delete last. Tasks of several projects have a spec
 * of their own (tasks-projects).
 *
 * FilterMenu and SortMenu stay open across picks: pick again in place, and
 * close with Escape before the next click.
 */

import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { openChats, openView } from '../helpers/tauri/navigation.js';

// Minimal 1x1 red PNG — valid image, tiny payload (matches composer.spec.ts's fixture).
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

async function openQuickDialog(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+Shift+T');
  await page.getByTestId('tasks-quick-dialog').waitFor({ timeout: 5_000 });
}

/**
 * Show the session panel, which always renders the Tasks section once open —
 * there is no per-card toggle any more (D20). `title-bar-details` TOGGLES the
 * WHOLE panel — clicking it while the panel is up would close it — so this
 * only clicks when the panel is absent.
 */
async function openTasksCard(page: Page): Promise<void> {
  const card = page.getByTestId('session-panel-card-tasks');
  if ((await card.count()) === 0) await page.getByTestId('session-panel-toggle').click();
  await expect(card).toBeVisible({ timeout: 10_000 });
}

/** Select an option from a shadcn/Radix <Select> by its visible display text. */
async function selectOption(page: Page, triggerTestId: string, optionText: string): Promise<void> {
  await page.getByTestId(triggerTestId).click();
  await page.getByRole('option', { name: optionText, exact: true }).click();
}

const COLUMN_NAMES = { open: 'Open', in_progress: 'In progress', done: 'Done' };

/** The number beside each column's name, which an empty column leaves out. */
async function expectColumnCounts(page: Page, counts: Record<keyof typeof COLUMN_NAMES, number>): Promise<void> {
  for (const status of ['open', 'in_progress', 'done'] as const)
    await expect(page.getByTestId(`tasks-column-${status}`)).toHaveText(
      new RegExp(`^${COLUMN_NAMES[status]}${counts[status] || ''}(?!\\d)`),
    );
}

/** Attachment tile roots — excludes the `tasks-attach-add` button and the
 *  per-tile `tasks-attach-zoom-*` / `tasks-attach-delete-*` action buttons,
 *  all of which share the `tasks-attach-` prefix. */
function attachmentTiles(page: Page) {
  return page.locator(
    '[data-testid^="tasks-attach-"]:not([data-testid="tasks-attach-add"]):not([data-testid^="tasks-attach-zoom-"]):not([data-testid^="tasks-attach-delete-"])',
  );
}

test.describe('§tasks', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let testImagePath: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    // Wide enough for the session panel to dock INLINE (host must clear
    // INLINE_MIN_WIDTH = 1044); at the harness default of 1280 the panel
    // only floats, and the first board click would light-dismiss it.
    await app.page.setViewportSize({ width: 2100, height: 900 });
    project = await createTauriProject(app.page);
    testImagePath = path.join(project.projectPath, 'test-attachment.png');
    writeFileSync(testImagePath, Buffer.from(TINY_PNG_BASE64, 'base64'));
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  async function openBoard(page: Page): Promise<void> {
    await openView(page, 'tasks');
    await page.getByTestId('tasks-board').waitFor({ timeout: 10_000 });
  }

  async function closeBoard(page: Page): Promise<void> {
    await openChats(page);
    await expect(page.getByTestId('tasks-board')).toHaveCount(0, { timeout: 5_000 });
  }

  test('board and the Tasks card show empty state before any tasks exist', async () => {
    const { page } = app;

    await openBoard(page);
    const emptyBoard = page.getByTestId('tasks-board-empty');
    await expect(emptyBoard).toBeVisible({ timeout: 10_000 });
    await expect(emptyBoard).toContainText('No tasks yet');
    await closeBoard(page);

    // The Tasks card replaced the left-sidebar section; a project is active, so
    // it scopes to that project rather than showing the no-project note.
    await openTasksCard(page);
    const cardEmpty = page.getByTestId('session-panel-tasks-empty');
    await expect(cardEmpty).toBeVisible({ timeout: 10_000 });
    await expect(cardEmpty).toHaveText('No open project tasks');
    await expect(page.getByTestId('session-panel-tasks-no-project')).toHaveCount(0);
  });

  // ─── Quick-create (⌘⇧T) ─────────────────────────────────────────────────

  test('quick dialog creates task #1 from title and details', async () => {
    const { page } = app;
    await openQuickDialog(page);

    await page.getByTestId('tasks-quick-title').fill('Fix the login redirect');
    await page.getByTestId('tasks-quick-body').fill('Redirect loops back to /login after SSO callback.');
    await page.getByTestId('tasks-quick-create').click();

    await expect(page.getByTestId('tasks-quick-dialog')).toHaveCount(0, { timeout: 5_000 });

    await openBoard(page);
    const card = page.getByTestId('tasks-card-1');
    await expect(card).toBeVisible({ timeout: 10_000 });
    await expect(card).toContainText('Fix the login redirect');
    await closeBoard(page);
  });

  // ─── Sidebar "New task" → full-field create ────────────────────────────

  test('sidebar "New task" row creates task #2 via the full edit modal', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-sidebar-new').click();
    const title = page.getByTestId('tasks-edit-title');
    await title.waitFor({ timeout: 5_000 });
    // Create mode: no delete button, Save button reads "Create task".
    await expect(page.getByTestId('tasks-edit-delete')).toHaveCount(0);
    await expect(page.getByTestId('tasks-edit-save')).toHaveText('Create task');

    await title.fill('Second task');
    await selectOption(page, 'tasks-edit-type', 'Bug');
    await selectOption(page, 'tasks-edit-priority', 'High');
    await selectOption(page, 'tasks-edit-status', 'In progress');
    await page.getByTestId('tasks-edit-save').click();

    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });
    const card = page.getByTestId('tasks-card-2');
    await expect(card).toBeVisible({ timeout: 10_000 });
    // TaskCard has no per-field type testid — assert its text instead.
    await expect(card).toContainText('Bug');
    await expect(page.getByTestId('tasks-column-in_progress').getByTestId('tasks-card-2')).toBeVisible();
    await closeBoard(page);
  });

  test('each column counts its tasks', async () => {
    const { page } = app;
    await openBoard(page);
    await expectColumnCounts(page, { open: 1, in_progress: 1, done: 0 });
    await expect(page.getByTestId('tasks-card-1')).toBeVisible();
    await expect(page.getByTestId('tasks-card-2')).toBeVisible();
    await closeBoard(page);
  });

  // ─── Status cycle (sidebar row, reflected on the board) ─────────────────

  // The List/Board switch is gone — the board is the only view — so the
  // per-task cycle control lives in the sidebar's compact list now
  // (TaskSidebarRow, unchanged by this redesign); cycling it is asserted
  // against the board's column membership rather than a list group.
  test('sidebar row: status cycle button cycles open → in_progress → done → open, reflected on the board', async () => {
    const { page } = app;
    await openBoard(page);

    await expect(page.getByTestId('tasks-column-open').getByTestId('tasks-card-1')).toBeVisible();
    await page.getByTestId('tasks-sidebar-cycle-1').click(); // open -> in_progress
    await expect(page.getByTestId('tasks-column-in_progress').getByTestId('tasks-card-1')).toBeVisible({
      timeout: 5_000,
    });
    await expect(page.getByTestId('tasks-column-open').getByTestId('tasks-card-1')).toHaveCount(0);

    await page.getByTestId('tasks-sidebar-cycle-1').click(); // in_progress -> done
    await expect(page.getByTestId('tasks-column-done').getByTestId('tasks-card-1')).toBeVisible({
      timeout: 5_000,
    });
    // 'done' is collapsed by default in the sidebar — expand to reach the
    // cycle button again.
    await page.getByTestId('tasks-sidebar-group-toggle-Done').click();
    await page.getByTestId('tasks-sidebar-cycle-1').click(); // done -> open

    await expect(page.getByTestId('tasks-column-open').getByTestId('tasks-card-1')).toBeVisible({
      timeout: 5_000,
    });

    await closeBoard(page);
  });

  // ─── Edit modal: full fields ─────────────────────────────────────────────

  test('edit modal: type/priority/status selects + labels/assignees/milestone save and persist', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveValue('Fix the login redirect');

    await selectOption(page, 'tasks-edit-type', 'Enhancement');
    await selectOption(page, 'tasks-edit-priority', 'Low');
    await selectOption(page, 'tasks-edit-status', 'In progress');

    await page.getByTestId('tasks-label-input').fill('urgent');
    await page.getByTestId('tasks-label-input').press('Enter');
    await expect(page.getByTestId('tasks-label-pill-urgent')).toBeVisible();
    await page.getByTestId('tasks-label-input').fill('backend');
    await page.getByTestId('tasks-label-input').press('Enter');
    await expect(page.getByTestId('tasks-label-pill-backend')).toBeVisible();
    await page.getByTestId('tasks-label-remove-backend').click();
    await expect(page.getByTestId('tasks-label-pill-backend')).toHaveCount(0);
    await expect(page.getByTestId('tasks-label-pill-urgent')).toBeVisible();

    await page.getByTestId('tasks-edit-assignees').fill('alice, bob');
    await page.getByTestId('tasks-edit-milestone').fill('v1.0');

    await expect(page.getByTestId('tasks-edit-save')).toHaveText('Save changes');
    await page.getByTestId('tasks-edit-save').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });

    // Reopen to confirm persistence.
    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveValue('Fix the login redirect');
    await expect(page.getByTestId('tasks-edit-assignees')).toHaveValue('alice, bob');
    await expect(page.getByTestId('tasks-edit-milestone')).toHaveValue('v1.0');
    await expect(page.getByTestId('tasks-label-pill-urgent')).toBeVisible();
    await expect(page.getByTestId('tasks-label-pill-backend')).toHaveCount(0);
    await expect(page.getByTestId('tasks-edit-start')).toBeVisible();
    await page.getByTestId('tasks-edit-cancel').click();

    // TaskCard has no per-field type testid — assert its text instead.
    await expect(page.getByTestId('tasks-card-1')).toContainText('Enhancement');
    await closeBoard(page);
  });

  // ─── Edit modal: dependency picker ───────────────────────────────────────

  test('edit modal: dependency picker adds and removes a dependency on task #2', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();
    await page.getByTestId('tasks-dep-input').click();
    await page.getByTestId('tasks-dep-opt-2').click();
    await expect(page.getByTestId('tasks-dep-pill-2')).toBeVisible();
    await page.getByTestId('tasks-edit-save').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });

    // Reopen — dependency persisted.
    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-dep-pill-2')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('tasks-dep-remove-2').click();
    await expect(page.getByTestId('tasks-dep-pill-2')).toHaveCount(0);
    await page.getByTestId('tasks-edit-save').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });

    // Reopen — removal persisted.
    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-dep-pill-2')).toHaveCount(0, { timeout: 5_000 });
    await page.getByTestId('tasks-edit-cancel').click();

    await closeBoard(page);
  });

  // ─── Edit modal: attachments ─────────────────────────────────────────────

  test('edit modal: attachments add and delete', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-card-1').hover();
    await page.getByTestId('tasks-card-1').click();
    await page.getByTestId('tasks-read-edit').click();

    await expect(attachmentTiles(page)).toHaveCount(0);
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByTestId('tasks-attach-add').click();
    const chooser = await chooserPromise;
    await chooser.setFiles(testImagePath);

    const tiles = attachmentTiles(page);
    await expect(tiles).toHaveCount(1, { timeout: 10_000 });

    await page.locator('[data-testid^="tasks-attach-delete-"]').first().click();
    await expect(tiles).toHaveCount(0, { timeout: 10_000 });

    await page.getByTestId('tasks-edit-cancel').click();
    await closeBoard(page);
  });

  // ─── Seed 3 more tasks (filter/sort/drawer fixtures) ────────────────────

  test('seeds tasks #3, #4, #5 for filter/sort/drawer coverage', async () => {
    const { page } = app;

    await openQuickDialog(page);
    await page.getByTestId('tasks-quick-title').fill('Alpha bug report');
    await page.getByTestId('tasks-quick-create').click();
    await expect(page.getByTestId('tasks-quick-dialog')).toHaveCount(0, { timeout: 5_000 });

    await openQuickDialog(page);
    await page.getByTestId('tasks-quick-title').fill('Beta enhancement idea');
    await page.getByTestId('tasks-quick-create').click();
    await expect(page.getByTestId('tasks-quick-dialog')).toHaveCount(0, { timeout: 5_000 });

    await openBoard(page);
    for (const [number, priority] of [
      [3, 'High'],
      [4, 'Low'],
    ] as const) {
      await page.getByTestId(`tasks-card-${number}`).click();
      await page.getByTestId('tasks-read-edit').click();
      if (number === 3) await selectOption(page, 'tasks-edit-type', 'Bug');
      await selectOption(page, 'tasks-edit-priority', priority);
      await page.getByTestId('tasks-edit-save').click();
    }
    await page.getByTestId('tasks-sidebar-new').click();
    await page.getByTestId('tasks-edit-title').fill('Zulu security review');
    await selectOption(page, 'tasks-edit-type', 'Enhancement');
    await selectOption(page, 'tasks-edit-priority', 'Critical');
    await page.getByTestId('tasks-edit-save').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });

    await expect(page.getByTestId('tasks-card-3')).toContainText('Alpha bug report');
    await expect(page.getByTestId('tasks-card-4')).toContainText('Beta enhancement idea');
    await expect(page.getByTestId('tasks-card-5')).toContainText('Zulu security review');
    await closeBoard(page);
  });

  // ─── Filters ─────────────────────────────────────────────────────────────

  test('filters: search narrows the board; the priority filter narrows further; Clear resets', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-filter-search').fill('Alpha');
    await expect(page.getByTestId('tasks-card-3')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('tasks-card-1')).toHaveCount(0);
    await expect(page.getByTestId('tasks-card-4')).toHaveCount(0);
    await page.getByTestId('tasks-filter-search').fill('');

    // Only task #5 ("Zulu security review") has priority=critical. FilterMenu is a
    // native DropdownMenu of checkbox items that `preventDefault()` on select (so
    // several filters can be ticked in one open); Escape is the deterministic close,
    // and the next click must not race the menu's exit.
    await page.getByTestId('tasks-filter').click();
    await page.getByTestId('tasks-filter-priority').click();
    await page.getByTestId('tasks-filter-opt-critical').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tasks-filter-opt-critical')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('tasks-card-5')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('tasks-card-1')).toHaveCount(0);
    await expect(page.getByTestId('tasks-card-3')).toHaveCount(0);
    await expect(page.getByTestId('tasks-filter-remove-priority')).toBeVisible();

    await page.getByTestId('tasks-filter-clear').click();
    await expect(page.getByTestId('tasks-card-1')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('tasks-card-3')).toBeVisible();
    await expect(page.getByTestId('tasks-card-5')).toBeVisible();
    await expect(page.getByTestId('tasks-filter-clear')).toHaveCount(0);

    await closeBoard(page);
  });

  // ─── Sort ────────────────────────────────────────────────────────────────

  // At this point the 'open' status bucket holds exactly #3 (high), #4 (low),
  // #5 (critical) — #1 and #2 are 'in_progress'. The board groups columns by a
  // fixed status order (TaskBoardView.COLUMNS) but sorts WITHIN a column by the
  // active TodoSort, so reading card order inside `tasks-column-open` isolates
  // the sort behavior from status grouping.
  test('sort menu: Number (default) then Priority reorder the open column deterministically', async () => {
    const { page } = app;
    await openBoard(page);

    const openColumn = page.getByTestId('tasks-column-open');
    // TaskCard's own hover-action buttons (`tasks-card-start-<n>` etc.) share the
    // `tasks-card-` prefix with the card root (`tasks-card-<n>`) — exclude them.
    const cards = openColumn.locator(
      '[data-testid^="tasks-card-"]:not([data-testid^="tasks-card-start-"]):not([data-testid^="tasks-card-menu-"]):not([data-testid^="tasks-card-delete-"])',
    );
    await expect(cards).toHaveCount(3, { timeout: 10_000 });

    // Default sort = number descending (newest first): #5, #4, #3.
    await expect(cards).toHaveText([/#5/, /#4/, /#3/]);

    // SortMenu is a native DropdownMenu whose radio items `preventDefault()` on
    // select (SortMenu.tsx), so it stays open across picks — one trigger click,
    // then both picks in place. Re-clicking the trigger would toggle the open
    // menu SHUT, and the second option would never be there to click.
    await page.getByTestId('tasks-sort-menu').click();
    // Picking the already-active key flips its direction: #3, #4, #5.
    await page.getByTestId('tasks-sort-option-number').click();
    await expect(cards).toHaveText([/#3/, /#4/, /#5/]);

    // First pick of Priority defaults to ascending (critical=0 first): #5, #3, #4.
    await page.getByTestId('tasks-sort-option-priority').click();
    await expect(cards).toHaveText([/#5/, /#3/, /#4/]);

    // Close deterministically — a modal DropdownMenu left open puts
    // `pointer-events: none` on the document and breaks the next click.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tasks-sort-option-priority')).toHaveCount(0, { timeout: 5_000 });

    await closeBoard(page);
  });

  // ─── Session-panel Tasks card ────────────────────────────────────────────

  // Successor to the left-sidebar section's coverage: rows, the quick-add row, and
  // row → edit modal. The card and the board share one zustand store
  // (use-todos-store.ts, refetch-on-mutation), so the rows below reflect every
  // task the board and the quick dialog created above without a reload.
  test('tasks card: rows, the quick-add row, and a row opening its edit modal', async () => {
    const { page } = app;
    await openTasksCard(page);

    // All 5 tasks are still open/in_progress (none done) at this point, and five
    // is what the section shows before it offers Show all.
    for (const n of [1, 2, 3, 4, 5]) {
      await expect(page.getByTestId(`session-panel-task-row-${n}`)).toBeVisible({ timeout: 10_000 });
    }
    await expect(page.getByTestId('session-panel-tasks-empty')).toHaveCount(0);

    // The first row IS the create input (Reminders-style) — there is no create
    // modal on this card any more. Escape abandons the draft title without
    // creating anything; Enter is the create gesture, pinned in the next test.
    const quickAdd = page.getByTestId('session-panel-tasks-new');
    await expect(quickAdd).toHaveAttribute('placeholder', 'New task');
    await quickAdd.fill('Abandoned quick-add draft');
    await quickAdd.press('Escape');
    await expect(quickAdd).toHaveValue('');
    await expect(page.getByTestId('session-panel-task-row-6')).toHaveCount(0);

    await page.getByTestId('session-panel-task-row-3').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveValue('Alpha bug report', { timeout: 5_000 });
    await page.getByTestId('tasks-edit-cancel').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });
  });

  // The section lists the newest five and keeps the rest behind Show all. The 6th
  // task is created through the section's own quick-add row, so the create gesture
  // (type + Enter) and the live refresh ride along.
  test('tasks card: quick-add creates a 6th task, which pushes the oldest behind Show all', async () => {
    const { page } = app;
    await openTasksCard(page);

    const quickAdd = page.getByTestId('session-panel-tasks-new');
    await quickAdd.fill('Overflow fixture task');
    await quickAdd.press('Enter');
    // The input clears, ready for the next task. Focus is NOT asserted: the row
    // disables itself while the create is in flight (`disabled={adding}`), which
    // blurs it, and nothing restores focus afterwards — so the component's
    // "focus stays" claim is not a behaviour this spec can pin today.
    await expect(quickAdd).toHaveValue('', { timeout: 10_000 });

    // Newest first: #6 leads, and #1 is the one that no longer fits.
    const row6 = page.getByTestId('session-panel-task-row-6');
    await expect(row6).toBeVisible({ timeout: 10_000 });
    await expect(row6).toContainText('Overflow fixture task');
    const row1 = page.getByTestId('session-panel-task-row-1');
    await expect(row1).toHaveCount(0);
    const showAll = page.getByTestId('session-panel-tasks-all');
    await expect(showAll).toHaveText('Show all 6');
    await showAll.click();
    for (const n of [1, 2, 3, 4, 5]) {
      await expect(page.getByTestId(`session-panel-task-row-${n}`)).toBeVisible();
    }
    await showAll.click();
    await expect(row1).toHaveCount(0);

    // Delete the fixture so the later delete tests keep their active counts.
    await openBoard(page);
    await page.getByTestId('tasks-card-6').hover();
    await page.getByTestId('tasks-card-menu-6').click();
    await page.getByTestId('tasks-card-delete-6').click();
    await page.getByTestId('tasks-delete-confirm-confirm').click();
    await expect(page.getByTestId('tasks-card-6')).toHaveCount(0, { timeout: 5_000 });
    await closeBoard(page);

    // The card follows the deletion through the shared store.
    await expect(row6).toHaveCount(0, { timeout: 5_000 });
  });

  // ─── Delete ──────────────────────────────────────────────────────────────

  test('delete a task from the board', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-card-2').hover();
    await page.getByTestId('tasks-card-menu-2').click();
    await page.getByTestId('tasks-card-delete-2').click();
    await page.getByTestId('tasks-delete-confirm-confirm').click();
    await expect(page.getByTestId('tasks-card-2')).toHaveCount(0, { timeout: 5_000 });
    await expectColumnCounts(page, { open: 3, in_progress: 1, done: 0 });

    await closeBoard(page);
  });

  test('delete a task from the edit modal', async () => {
    const { page } = app;
    await openBoard(page);

    await page.getByTestId('tasks-card-4').hover();
    await page.getByTestId('tasks-card-4').click();
    await page.getByTestId('tasks-read-edit').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveValue('Beta enhancement idea');
    await page.getByTestId('tasks-edit-delete').click();
    await page.getByTestId('tasks-delete-confirm-confirm').click();

    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('tasks-card-4')).toHaveCount(0, { timeout: 5_000 });
    await expectColumnCounts(page, { open: 2, in_progress: 1, done: 0 });

    await closeBoard(page);
  });

  // ─── Start session ───────────────────────────────────────────────────────

  test('start-session CTA creates a chat prefilled with the task message', async () => {
    const { page } = app;
    const rows = page.getByTestId('sessions-row');
    await expect(rows.first()).toBeVisible();
    const rowsBefore = await rows.count();

    await openBoard(page);
    await page.getByTestId('tasks-card-3').hover();
    await page.getByTestId('tasks-card-start-3').click();

    // TasksBoard.onStartSession starts the session asynchronously
    // (useStartTodoSession: create -> reload threads -> switchToThread ->
    // composer().setText(initialMessage)); the D3 seam then brings Chats back
    // on its own once the new session activates — no explicit rail click.
    await expect(rows).toHaveCount(rowsBefore + 1, { timeout: 20_000 });

    const composerInput = page.getByTestId('chat-composer-input');
    await expect(composerInput).toHaveValue(/#3 Alpha bug report/, { timeout: 15_000 });
  });
});
