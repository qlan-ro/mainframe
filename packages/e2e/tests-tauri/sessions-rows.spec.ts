import { test, expect } from '@playwright/test';
import { rmSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { daemonFetch } from '../fixtures/daemon.js';

test.describe('§sessions-rows Row selection, hover, context menu, pin, meta line', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatIdX: string;
  let chatIdY: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    chatIdX = await createTauriChat(app.page, project.projectId, 'default');
    chatIdY = await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('clicking a row selects it (data-active), deselecting the previously active row', async () => {
    const { page } = app;
    const sidebar = sessionsSidebar(page);
    const rowX = sidebar.row(chatIdX);
    const rowY = sidebar.row(chatIdY);

    // createTauriChat clicks the row it creates — Y (created last) starts active.
    await expect(rowY).toHaveAttribute('data-active', 'true', { timeout: 10_000 });

    await rowX.click();
    await expect(rowX).toHaveAttribute('data-active', 'true', { timeout: 10_000 });
    // Native ThreadListItemPrimitive.Root sets `data-active` conditionally (present only when
    // true, per the `data-[active=true]:...` Tailwind selectors in SessionRow.tsx) — it is never
    // emitted as the literal string "false" when inactive, only omitted. Root-caused live: the
    // deselected row's `data-active` attribute value is `null` (absent), not "false".
    await expect(rowY).not.toHaveAttribute('data-active', 'true');
  });

  test('a fresh, read chat shows the time under its project', async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);

    await page.mouse.move(0, 0);
    await page.getByTestId('chat-composer-input').focus();
    await expect(rowX.getByTestId('sessions-row-status')).toHaveAttribute('data-status', 'idle');
    await expect(rowX.getByTestId('sessions-row-relative-time')).toBeVisible();
    await expect(rowX.getByTestId('sessions-row-title')).not.toHaveAttribute('data-unread');
    await expect(page.getByTestId(`project-home-${project.projectId}`)).toContainText(
      path.basename(project.projectPath),
    );
  });

  test('hovering a row reveals the pin and replaces the time with archive', async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);
    const relTime = rowX.getByTestId('sessions-row-relative-time');
    const tagsBtn = rowX.getByRole('button', { name: /tags/i });
    // The inline Rename hover button was dropped by design (the context menu owns
    // Rename — SessionRowHoverActions.tsx) and a Pin/Unpin button added as the
    // primary pin entry point.
    const pinBtn = rowX.getByTestId('sessions-row-action-pin');
    const archiveBtn = rowX.getByTestId('sessions-row-action-archive');

    // Establish a clean non-hovered baseline first — the previous test's
    // `rowX.click()` leaves the real mouse cursor positioned over this row,
    // which would otherwise arrive here already hovered.
    await page.mouse.move(0, 0);
    await expect(relTime).toBeVisible();
    // The cluster is MOUNTED from the row's hover state, not CSS-hidden: a display
    // flip left an open Hint tooltip anchored to a zero-rect element the instant
    // the pointer left the row (SessionRowHoverActions.tsx header). So absence,
    // not invisibility.
    await expect(tagsBtn).toHaveCount(0);

    await rowX.hover();
    await expect(tagsBtn).toHaveCount(0);
    await expect(pinBtn).toBeVisible();
    await expect(archiveBtn).toBeVisible();
    await expect(relTime).toBeHidden();

    await page.mouse.move(0, 0);
    await expect(relTime).toBeVisible();
    await expect(archiveBtn).toHaveCount(0);
    await expect(tagsBtn).toHaveCount(0);
  });

  test('right-click context menu shows exactly Pin, Rename, Tags, Archive before any message has been sent', async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);

    await rowX.click({ button: 'right' });
    const pinItem = page.getByTestId('sessions-ctx-pin');
    await expect(pinItem).toBeVisible({ timeout: 5_000 });
    await expect(pinItem).toContainText('Pin');
    await expect(page.getByTestId('sessions-ctx-rename')).toBeVisible();
    await expect(page.getByTestId('sessions-ctx-tags')).toBeVisible();
    await expect(page.getByTestId('sessions-ctx-archive')).toBeVisible();

    // Past the hover card's 500ms open delay, with the pointer still resting on the
    // row from the right-click: the card must NOT open over the menu. It used to,
    // and since Radix only lets its TOP dismissable layer answer Escape, the menu
    // then stayed up (a CI-only failure — locally the assertions above finish inside
    // the 500ms). SessionRow refuses the open while its context menu is up.
    await page.waitForTimeout(900);
    await expect(page.locator('[data-slot="hover-card-content"]')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(pinItem).toHaveCount(0, { timeout: 5_000 });
  });

  test('pinning via the context menu marks the row and puts it first; unpinning reverts it', async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);
    const order = () => page.getByTestId('sessions-row').evaluateAll((rows) => rows.map((r) => r.dataset['chatId']));
    const pins = page.getByTestId('sessions-row-pinned');
    // Y was made last, so it leads until X is pinned.
    await expect.poll(order).toEqual([chatIdY, chatIdX]);

    await rowX.click({ button: 'right' });
    await page.getByTestId('sessions-ctx-pin').click();
    await expect.poll(order).toEqual([chatIdX, chatIdY]);
    await expect(pins).toHaveCount(1);

    await rowX.click({ button: 'right' });
    const unpinItem = page.getByTestId('sessions-ctx-pin');
    await expect(unpinItem).toContainText('Unpin');
    await unpinItem.click();
    await expect.poll(order).toEqual([chatIdY, chatIdX]);
    await expect(pins).toHaveCount(0);
  });

  test("hover card names the row's project", async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);

    await rowX.hover();
    const cardProject = page.getByTestId('sessions-meta-card-project');
    // Exactly one card, named before the visibility check: a click-focused row used
    // to open a SECOND card that no pointerleave ever closed (Radix opens on focus
    // too), and the strict-mode violation that produced read as a locator error
    // rather than the duplicate-card bug it was.
    await expect(cardProject).toHaveCount(1, { timeout: 5_000 });
    await expect(cardProject).toBeVisible({ timeout: 5_000 });
    await expect(cardProject).toContainText(path.basename(project.projectPath));
  });

  test('applying a tag names it on the hover card', async () => {
    const { page } = app;
    const rowX = sessionsSidebar(page).row(chatIdX);
    const tagName = 'e2e-rows-meta';

    await rowX.hover();
    await rowX.click({ button: 'right' });
    await page.getByTestId('sessions-ctx-tags').click();
    const popover = page.getByTestId('sessions-tag-popover');
    await expect(popover).toBeVisible({ timeout: 5_000 });

    const search = page.getByTestId('sessions-tag-popover-search');
    await search.fill(tagName);
    await search.press('Enter');

    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0, { timeout: 5_000 });

    await page.mouse.move(0, 0);
    await rowX.hover();
    await expect(page.getByTestId('sessions-meta-card-tags')).toContainText(tagName, { timeout: 5_000 });
    await page.mouse.move(0, 0);
  });
});

// ─── Worktree on the hover card + missing state ───────────────────────────────────────

test.describe('§sessions-rows Worktree on the hover card + missing state', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the hover card names the worktree, and warns once it goes missing on disk', async () => {
    const { page } = app;
    const row = sessionsSidebar(page).row(chatId);

    const enableRes = await daemonFetch(`/api/chats/${chatId}/enable-worktree`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseBranch: 'main', branchName: 'e2e-rows-worktree' }),
    });
    expect(enableRes.ok).toBe(true);

    await row.hover();
    await expect(page.getByTestId('sessions-meta-card-worktree')).toContainText('Worktree', { timeout: 15_000 });
    await expect(page.getByTestId('sessions-meta-card-warning')).toHaveCount(0);
    await page.mouse.move(0, 0);

    const chatRes = await daemonFetch(`/api/chats/${chatId}`);
    const chatBody = (await chatRes.json()) as { data?: { worktreePath?: string } };
    const worktreePath = chatBody.data?.worktreePath;
    if (!worktreePath) throw new Error('enable-worktree did not set worktreePath on the chat');
    rmSync(worktreePath, { recursive: true, force: true });

    // No FS watch on the daemon side — a reload forces the isWorktreePresent
    // re-check that flips worktreeMissing (see enrichChat in chat-manager.ts).
    await page.reload();
    await waitConnected(page);

    // The session still works, so the row keeps showing the time (L2).
    await expect(row.getByTestId('sessions-row-status')).toHaveAttribute('data-status', 'idle', { timeout: 15_000 });

    await row.hover();
    const warning = page.getByTestId('sessions-meta-card-warning');
    await expect(warning).toBeVisible({ timeout: 15_000 });
    await expect(warning).toContainText('Worktree missing');
  });
});
