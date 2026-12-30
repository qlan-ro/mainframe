/**
 * §automations-library — the Automations view: every project's automations in
 * the sidebar, and one automation's details with its project and Delete.
 *
 * The daemon announces no automation create or delete, so each scenario reloads
 * after a REST mutation before it asserts.
 */

import path from 'path';
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import {
  createTauriProject,
  createTauriAutomation,
  cleanupTauriProject,
  type TauriProject,
} from '../helpers/tauri/setup.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { openView } from '../helpers/tauri/navigation.js';

/** Reloads, for what was seeded behind the app's back, and shows the Automations view. */
async function openAutomations(page: Page): Promise<void> {
  await page.reload();
  await waitConnected(page);
  await openView(page, 'automations');
  await expect(page.getByTestId('automations-view')).toBeVisible({ timeout: 10_000 });
}

// ─── §automations-library ─────────────────────────────────────────────────

test.describe('§automations-library', () => {
  let app: TauriAppFixture;
  let projectA: TauriProject;
  let projectB: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    projectA = await createTauriProject(app.page);
    projectB = await createTauriProject(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(projectA);
    cleanupTauriProject(projectB);
    await closeTauriApp(app);
  });

  test('delete, confirmed: accepting the confirm dialog removes the row and it stays gone after a reload', async () => {
    const { page } = app;
    // Two automations: the anchor is never deleted, so the post-delete
    // reload assertion is real — without it, a view that never loaded
    // anything would also show zero rows for the (otherwise sole) target.
    const anchorId = await createTauriAutomation({ name: 'delete-confirmed anchor', projectId: projectA.projectId });
    const targetId = await createTauriAutomation({ name: 'delete-confirmed target', projectId: projectA.projectId });

    await openAutomations(page);

    await expect(page.getByTestId(`automations-sidebar-row-${targetId}`)).toBeVisible();
    await page.getByTestId(`automations-sidebar-row-${targetId}`).click();
    await expect(page.getByTestId('automations-details')).toBeVisible();

    await page.getByTestId('automations-details-delete').click();
    const confirmDialog = page.getByTestId('automations-delete-confirm');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toContainText('delete-confirmed target');

    await page.getByTestId('automations-delete-confirm-confirm').click();
    await expect(confirmDialog).toHaveCount(0);
    await expect(page.getByTestId(`automations-sidebar-row-${targetId}`)).toHaveCount(0);

    await openAutomations(page);

    // Order matters: the anchor row can only appear from a landed reload
    // (the list starts empty after a fresh page load), which is what makes
    // the target's absence next mean "deleted server-side" rather than
    // "nothing loaded yet".
    await expect(page.getByTestId(`automations-sidebar-row-${anchorId}`)).toBeVisible();
    await expect(page.getByTestId(`automations-sidebar-row-${targetId}`)).toHaveCount(0);
  });

  test('delete, cancelled: dismissing the confirm dialog leaves the row intact after a reload', async () => {
    const { page } = app;
    const targetId = await createTauriAutomation({ name: 'delete-cancelled target', projectId: projectA.projectId });

    await openAutomations(page);

    await page.getByTestId(`automations-sidebar-row-${targetId}`).click();
    await expect(page.getByTestId('automations-details')).toBeVisible();

    await page.getByTestId('automations-details-delete').click();
    const confirmDialog = page.getByTestId('automations-delete-confirm');
    await expect(confirmDialog).toBeVisible();

    await page.getByTestId('automations-delete-confirm-cancel').click();
    await expect(confirmDialog).toHaveCount(0);
    await expect(page.getByTestId('automations-details')).toBeVisible();

    await openAutomations(page);

    // The automation was never deleted server-side, so the row survives a
    // landed reload too, not just the un-refreshed DOM from before the cancel.
    await expect(page.getByTestId(`automations-sidebar-row-${targetId}`)).toBeVisible();
  });

  test('badge, scoped: a project-scoped automation shows its project name in Details', async () => {
    const { page } = app;
    const targetId = await createTauriAutomation({ name: 'badge scoped target', projectId: projectA.projectId });

    await openAutomations(page);
    await page.getByTestId(`automations-sidebar-row-${targetId}`).click();

    await expect(page.getByTestId('automations-details-project')).toHaveText(path.basename(projectA.projectPath));
  });

  test('badge, unscoped: an automation with no project scope reads "All projects" in Details', async () => {
    const { page } = app;
    const targetId = await createTauriAutomation({ name: 'badge unscoped target' });

    await openAutomations(page);
    await page.getByTestId(`automations-sidebar-row-${targetId}`).click();

    await expect(page.getByTestId('automations-details-project')).toHaveText('All projects');
  });

  test('the sidebar lists the automations of every project, and those of none', async () => {
    const { page } = app;
    const ofA = await createTauriAutomation({ name: 'of project A', projectId: projectA.projectId });
    const ofB = await createTauriAutomation({ name: 'of project B', projectId: projectB.projectId });
    const ofNone = await createTauriAutomation({ name: 'of no project' });

    await openAutomations(page);

    for (const id of [ofA, ofB, ofNone]) await expect(page.getByTestId(`automations-sidebar-row-${id}`)).toBeVisible();
    await page.getByTestId(`automations-sidebar-row-${ofB}`).click();
    await expect(page.getByTestId('automations-details-project')).toHaveText(path.basename(projectB.projectPath));
  });
});
