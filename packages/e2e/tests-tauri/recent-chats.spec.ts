/**
 * §recent-chats — moving between conversations: the header names the open one
 * and opens search, ⌃⇥ goes back through the chats opened in this run, and a
 * digit opens a session by its place in the sidebar.
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { renameChat } from '../helpers/tauri/chats.js';
import { composer, sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';

const header = (page: Page) => page.getByTestId('chat-header-title');

test.describe('§recent-chats', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeEach(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    for (const title of ['First', 'Second', 'Third']) {
      await renameChat(await createTauriChat(app.page, project.projectId), title);
      await expect(header(app.page)).toContainText(title);
    }
  });

  test.afterEach(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the header names the conversation with its project, and switches through search', async () => {
    const { page } = app;
    const name = project.projectPath.split('/').pop()!;
    await expect(page.getByTestId('chat-header').getByRole('button', { name, exact: true })).toBeVisible();
    await expect(header(page)).toHaveAccessibleName('Third');
    await page.getByTestId('session-search').click();
    await page.getByTestId('search-palette-input').fill('First');
    await page.getByRole('option', { name: /First/ }).click();
    await expect(header(page)).toContainText('First');
  });

  test('⌃⇥ steps back through the chats opened here and ⌃⇧⇥ forward again', async () => {
    const { page } = app;
    await page.keyboard.press('Control+Tab');
    await expect(header(page)).toContainText('Second');
    await page.keyboard.press('Control+Tab');
    await expect(header(page)).toContainText('First');
    await page.keyboard.press('Control+Shift+Tab');
    await expect(header(page)).toContainText('Second');
  });

  test('leaving a chat keeps what was typed in it, and its row', async () => {
    const { page } = app;
    await composer(page).type('not sent yet');
    await page.keyboard.press('Control+Tab');
    await expect(header(page)).toContainText('Second');
    await expect(composer(page).input()).toHaveValue('');
    await expect(page.getByTestId('sessions-row')).toHaveCount(3);
    await page.keyboard.press('Control+Shift+Tab');
    await expect(composer(page).input()).toHaveValue('not sent yet');
  });

  test('a digit opens the session at that place in the sidebar', async () => {
    const { page } = app;
    const target = page.getByTestId('sessions-row').last();
    const chatId = (await target.getAttribute('data-chat-id'))!;
    await page.keyboard.press('ControlOrMeta+3');
    await expect(sessionsSidebar(page).row(chatId)).toHaveAttribute('data-active', 'true');
    await expect(header(page)).toContainText((await target.getByTestId('sessions-row-title').textContent())!);
  });
});
