/** §tasks-projects — the Tasks page over several projects: what it merges, how it narrows, and where a new task goes. */
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { closeMenus } from '../helpers/tauri/menus.js';
import { openView } from '../helpers/tauri/navigation.js';
import { createTauriProject, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { seedTask } from '../helpers/tauri/todos.js';

const board = (page: Page) => page.getByTestId('tasks-board');
const card = (page: Page, title: string) =>
  board(page).locator('[data-testid^="tasks-card-"][draggable="true"]').filter({ hasText: title });

test.describe('§tasks-projects', () => {
  let app: TauriAppFixture;
  let desk: TauriProject;
  let garden: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    desk = await createTauriProject(app.page);
    garden = await createTauriProject(app.page);
    await seedTask(desk.projectId, 'Sort the cables');
    await seedTask(garden.projectId, 'Water the ferns');
    await openView(app.page, 'tasks');
  });

  test.afterAll(async () => {
    cleanupTauriProject(desk);
    cleanupTauriProject(garden);
    await closeTauriApp(app);
  });

  test('the board and the sidebar list both projects’ tasks, each with its project', async () => {
    const { page } = app;
    for (const [title, project] of [
      ['Sort the cables', desk],
      ['Water the ferns', garden],
    ] as const) {
      await expect(card(page, title)).toBeVisible();
      await expect(page.locator('[data-testid^="tasks-sidebar-row-"]').filter({ hasText: title })).toBeVisible();
      await card(page, title).getByTestId('tasks-card-project-1').hover();
      await expect(page.getByRole('tooltip', { name: path.basename(project.projectPath) })).toBeAttached();
    }
    // GitHub sync belongs to one repository.
    await expect(page.getByTestId('tasks-github-link')).toHaveCount(0);
  });

  test('the project filter leaves one project, whose cards then need no badge', async () => {
    const { page } = app;
    await page.getByTestId('tasks-filter').click();
    await page.getByTestId('tasks-filter-project').click();
    await page.getByTestId(`tasks-filter-opt-${garden.projectId}`).click();
    await closeMenus(page);

    await expect(page.getByTestId('tasks-filter-remove-project')).toContainText(path.basename(garden.projectPath));
    await expect(card(page, 'Water the ferns')).toBeVisible();
    await expect(card(page, 'Sort the cables')).toHaveCount(0);
    await expect(page.getByTestId('tasks-card-project-1')).toHaveCount(0);

    await page.getByTestId('tasks-filter').click();
    await page.getByTestId('tasks-filter-clear-all').click();
    await expect(card(page, 'Sort the cables')).toBeVisible();
  });

  test('a new task goes to the project picked in its form', async () => {
    const { page } = app;
    await page.getByTestId('tasks-sidebar-new').click();
    await page.getByTestId(`tasks-edit-project-${garden.projectId}`).click();
    await expect(page.getByTestId(`tasks-edit-project-${garden.projectId}`)).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('tasks-edit-title').fill('Prune the roses');
    await page.getByTestId('tasks-edit-save').click();
    await expect(page.getByTestId('tasks-edit-title')).toHaveCount(0);
    // The second task of the garden, and so its number two.
    await expect(card(page, 'Prune the roses')).toContainText('#2');
  });

  test('moving one of two tasks numbered 1 leaves the other where it is', async () => {
    const { page } = app;
    const row = page.locator('[data-testid="tasks-sidebar-row-1"]').filter({ hasText: 'Water the ferns' });
    await row.getByTestId('tasks-sidebar-cycle-1').click();
    await expect(page.getByTestId('tasks-column-in_progress')).toContainText('Water the ferns');
    await expect(page.getByTestId('tasks-column-open')).toContainText('Sort the cables');
  });
});
