/**
 * §sidebar-chrome — the ways into the sidebar's views and back, its footer and
 * its collapse. UI only: no agent turn.
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { openChats, openView } from '../helpers/tauri/navigation.js';

const composerInput = (page: Page) => page.getByTestId('chat-composer-input');

test.describe('§sidebar-chrome', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the footer opens Settings, and All projects leads back to the conversation', async () => {
    const { page } = app;
    const button = page.getByTestId('sidebar-settings');
    await button.click();
    await expect(page.getByTestId('settings-surface')).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('sidebar-back').click();
    await expect(page.getByTestId('settings-surface')).toHaveCount(0);
    await expect(composerInput(page)).toBeVisible();
  });

  test('the Tasks row opens the board', async () => {
    const { page } = app;
    await openView(page, 'tasks');
    await expect(page.getByTestId('tasks-board')).toBeVisible();
    await openChats(page);
  });

  test('the ⋯ menu lists Automations, Setup Advisor and keyboard shortcuts in order', async () => {
    const { page } = app;
    await page.getByTestId('title-bar-more').click();
    await expect(page.getByTestId('title-bar-more-menu').getByRole('menuitem')).toHaveText([
      /^Automations\s*Agent runs that start on their own$/,
      /^Setup Advisor\s*Suggests skills and plugins for a project$/,
      /^Keyboard shortcuts\s*See the keys for each action/,
    ]);
    await page.getByTestId('title-bar-more-automations').click();
    await expect(page.getByTestId('automations-view')).toBeVisible();
    await expect(page.getByTestId('automations-section-editor')).toBeVisible();
  });

  test('one view opens from another, and the back button leads back to the chat', async () => {
    const { page } = app;
    await openView(page, 'advisor');
    await expect(page.getByTestId('advisor-surface')).toBeVisible();
    const back = page.getByTestId('sidebar-back');
    await back.focus();
    await expect(back).toHaveAccessibleName('All projects');
    await back.click();
    await expect(page.locator('[data-slot="sidebar"][data-view="chats"]')).toBeVisible();
    await expect(composerInput(page)).toBeVisible();
  });

  test('the account button says the daemon is connected', async () => {
    const { page } = app;
    await expect(page.getByTestId('sidebar-account').locator('[aria-label="Connected"]')).toBeAttached();
  });

  test('clicking the sidebar rail collapses the panel and show-sidebar-button restores it', async () => {
    const { page } = app;
    const panel = page.locator('[data-slot="sidebar"]');
    await expect(panel).toHaveAttribute('data-state', 'expanded');
    await expect(page.getByTestId('show-sidebar-button')).toHaveCount(0);

    await page.locator('[data-slot="sidebar-rail"]').click();
    await expect(panel).toHaveAttribute('data-state', 'collapsed', { timeout: 5_000 });

    const showButton = page.getByTestId('show-sidebar-button');
    await expect(showButton).toBeVisible({ timeout: 5_000 });
    await showButton.click();

    await expect(panel).toHaveAttribute('data-state', 'expanded', { timeout: 5_000 });
    await expect(page.getByTestId('show-sidebar-button')).toHaveCount(0, { timeout: 5_000 });
  });

  test('⌘B toggles the panel from anywhere', async () => {
    const { page } = app;
    const panel = page.locator('[data-slot="sidebar"]');
    await expect(panel).toHaveAttribute('data-state', 'expanded');

    await page.keyboard.press('ControlOrMeta+b');
    await expect(panel).toHaveAttribute('data-state', 'collapsed', { timeout: 5_000 });

    await page.keyboard.press('ControlOrMeta+b');
    await expect(panel).toHaveAttribute('data-state', 'expanded', { timeout: 5_000 });
  });
});
