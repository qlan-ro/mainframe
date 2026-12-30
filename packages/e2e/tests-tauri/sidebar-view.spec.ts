/**
 * §sidebar-view — what the sidebar lists: folded and hidden projects, and the
 * View menu's session filters and order. No agent turn is needed.
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { enableWorktree, pinChat, renameChat, seedChat } from '../helpers/tauri/chats.js';
import { closeMenus } from '../helpers/tauri/menus.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import {
  expectOnlyProjectShown,
  listTauriProjects,
  openViewMenu,
  showOnlyProject,
  unfoldProject,
} from '../helpers/tauri/projects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { TOAST } from '../helpers/tauri/testids.js';
import { waitConnected } from '../helpers/tauri/wait.js';

const TAG = 'e2e-filter';
const rows = (page: Page) => page.getByTestId('sessions-row');
const titles = (page: Page) => page.getByTestId('sessions-row-title');

async function choose(page: Page, select: 'sessions-group' | 'sessions-status-filter', id: string): Promise<void> {
  await openViewMenu(page);
  if (select === 'sessions-group') await page.getByTestId(select).click();
  await page.getByTestId(`${select}-${id}`).click();
  await closeMenus(page);
}

async function tagSession(page: Page, chatId: string, tag: string): Promise<void> {
  const row = sessionsSidebar(page).row(chatId);
  await row.hover();
  await row.click({ button: 'right' });
  await page.getByTestId('sessions-ctx-tags').click();
  // Off the row: its hover card would open over the popover.
  await page.mouse.move(0, 0);
  await page.getByTestId('sessions-tag-popover-search').fill(tag);
  await page.getByTestId('sessions-tag-popover-search').press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sessions-tag-popover')).toHaveCount(0);
}

test.describe('§sidebar-view folded projects', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let pinned: string;
  let plain: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    pinned = await seedChat(project.projectId, 'Kept in view');
    plain = await seedChat(project.projectId, 'Out of the way');
    await pinChat(pinned);
    await app.page.reload();
    await waitConnected(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('a project starts folded and then lists only its pinned session', async () => {
    const { page } = app;
    const fold = page.getByTestId(`project-fold-${project.projectId}`);
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await sessionsSidebar(page).row(pinned).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(
      sessionsSidebar(page).row(pinned).locator('xpath=ancestor::*[.//*[@data-testid="sessions-row-pinned"]][1]'),
    ).toHaveCount(1);
  });

  test('unfolding lists every session, pinned first, and survives a restart', async () => {
    const { page } = app;
    await unfoldProject(page, project.projectId);
    await expect(titles(page)).toHaveText(['Kept in view', 'Out of the way']);
    await page.reload();
    await waitConnected(page);
    await expect(titles(page)).toHaveText(['Kept in view', 'Out of the way']);
  });

  test('a session opened in an unfolded project stays listed when the project is folded', async () => {
    const { page } = app;
    await sessionsSidebar(page).row(plain).click();
    // The arrow of an open project shows while its row is pointed at.
    await page.getByTestId(`project-home-${project.projectId}`).hover();
    await page.getByTestId(`project-fold-${project.projectId}`).click();
    await expect(sessionsSidebar(page).row(plain).getByTestId('sessions-row-title')).toHaveText('Out of the way');
  });

  test('a folded project keeps only its open session when activity is off', async () => {
    const { page } = app;
    await openViewMenu(page);
    await page.getByTestId('sidebar-view-activity').click();
    await closeMenus(page);
    await expect(titles(page)).toHaveText(['Out of the way']);
    await expect(sessionsSidebar(page).row(plain)).toHaveAttribute('data-active', 'true');
  });

  test('a project without sessions is only its name, and leads to its bots', async () => {
    const { page } = app;
    const empty = await createTauriProject(page);
    await page.getByTestId(`project-home-${empty.projectId}`).hover();
    await expect(page.getByTestId(`project-fold-${empty.projectId}`)).toHaveCount(0);
    await page.getByTestId(`project-bots-${empty.projectId}`).click();
    await expect(page.getByTestId(`project-new-bot-${empty.projectId}`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId(`project-home-${empty.projectId}`)).toBeVisible();
    cleanupTauriProject(empty);
  });
});

test.describe('§sidebar-view View menu', () => {
  let app: TauriAppFixture;
  let projectA: TauriProject;
  let projectB: TauriProject;
  let zebra: string;
  let apple: string;
  let chatB: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    projectA = await createTauriProject(app.page);
    projectB = await createTauriProject(app.page);
    apple = await createTauriChat(app.page, projectA.projectId);
    zebra = await createTauriChat(app.page, projectA.projectId);
    chatB = await createTauriChat(app.page, projectB.projectId);
    await renameChat(apple, 'Apple');
    await renameChat(zebra, 'Zebra');
    await renameChat(chatB, 'Mango');
    await expect(titles(app.page).filter({ hasText: 'Mango' })).toBeVisible();
  });

  test.afterAll(async () => {
    cleanupTauriProject(projectA);
    cleanupTauriProject(projectB);
    await closeTauriApp(app);
  });

  test('hiding a project takes its sessions along and leaves the open one alone', async () => {
    const { page } = app;
    await expect(rows(page)).toHaveCount(3);
    await showOnlyProject(page, projectA.projectId);
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId(`project-home-${projectB.projectId}`)).toHaveCount(0);
    await expect(page.getByTestId('sidebar-view')).toHaveAccessibleName('View: 1 of 2 projects shown');
    await expect(page.getByTestId('chat-header-title')).toHaveAccessibleName(/Mango$/);

    await page.reload();
    await waitConnected(page);
    await expectOnlyProjectShown(page, projectA.projectId);

    await openViewMenu(page);
    await page.getByTestId('sidebar-view-show-all').click();
    await closeMenus(page);
    await expect(page.getByTestId('sidebar-projects-tally')).toHaveCount(0);
    await expect(sessionsSidebar(page).row(chatB)).toHaveAttribute('data-active', 'true');
  });

  test('picking a tag leaves only the sessions that carry it, and the button says so', async () => {
    const { page } = app;
    await tagSession(page, apple, TAG);
    await openViewMenu(page);
    const chip = page.getByTestId(`sessions-tag-filter-${TAG}`);
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    // Several can be picked, so the menu stays.
    await expect(page.getByTestId('sidebar-view-menu')).toBeVisible();
    await closeMenus(page);

    await expect(titles(page)).toHaveText(['Apple']);
    await expect(page.getByTestId('sidebar-view')).toHaveAccessibleName(/sessions filtered$/);

    await openViewMenu(page);
    await page.getByTestId('sessions-tag-filter-clear').click();
    await closeMenus(page);
    await expect(rows(page)).toHaveCount(3);
  });

  test('a session in a worktree can be filtered for', async () => {
    const { page } = app;
    await enableWorktree(zebra, 'e2e-view-worktree');
    await openViewMenu(page);
    await page.getByTestId('sessions-tag-filter-synthetic-has-worktree').click();
    await closeMenus(page);
    await expect(titles(page)).toHaveText(['Zebra']);

    await openViewMenu(page);
    await page.getByTestId('sessions-tag-filter-clear').click();
    await closeMenus(page);
  });

  test('a filter nothing matches says so and clears from there', async () => {
    const { page } = app;
    await choose(page, 'sessions-status-filter', 'needs-you');
    await expect(rows(page)).toHaveCount(0);
    const empty = page.getByTestId('sidebar-sessions-empty');
    await expect(empty).toContainText('No session needs you.');
    await empty.getByRole('button', { name: 'Clear filters' }).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test('status groups sessions across projects and restores project headers', async () => {
    const { page } = app;
    await choose(page, 'sessions-group', 'status');
    await expect(page.getByTestId(`project-home-${projectB.projectId}`)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    await choose(page, 'sessions-group', 'project');
    await expect(page.getByTestId(`project-home-${projectB.projectId}`)).toBeVisible();
  });

  test('removing a project asks first, then takes it out of the sidebar', async () => {
    const { page } = app;
    await page.getByTestId(`project-home-${projectB.projectId}`).click({ button: 'right' });
    await page.getByTestId(`project-remove-${projectB.projectId}`).click();
    await expect(page.getByTestId('sessions-remove-project-dialog')).toBeVisible();
    await page.getByTestId('sessions-remove-project-dialog-confirm').click();

    await expect(page.getByTestId(`project-home-${projectB.projectId}`)).toHaveCount(0);
    expect((await listTauriProjects()).map((p) => p.id)).not.toContain(projectB.projectId);
    const toast = page.locator(TOAST.root).filter({ hasText: 'Project removed' });
    await expect(toast).toHaveAttribute('data-type', 'success');
    // Only error and permission toasts stay and get a close button (lib/toast.ts).
    await expect(toast.locator(TOAST.close)).toHaveCount(0);
    await expect(toast).toHaveCount(0, { timeout: 15_000 });
  });
});
