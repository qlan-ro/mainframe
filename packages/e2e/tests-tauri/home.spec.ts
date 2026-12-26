/** §home — the personal page: the day's list, its conversation, and what waits for the person in every project. */
import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { renameChat } from '../helpers/tauri/chats.js';
import { chatThread, composer, sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { choosePageTab, expectPageTab, openHome } from '../helpers/tauri/pages.js';
import {
  createTauriProject,
  createTauriChat,
  cleanupTauriProject,
  useMockByDefault,
  type TauriProject,
} from '../helpers/tauri/setup.js';
import { sendMessage, waitConnected, waitForIdle } from '../helpers/tauri/wait.js';

test.describe('§home', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging' });
    await useMockByDefault();
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('opens on its overview, with nothing waiting', async () => {
    const { page } = app;
    await openHome(page);
    await expectPageTab(page, 'overview');
    await expect(page.getByTestId('my-work-add-title')).toHaveAttribute('placeholder', 'Plan something for today');
    await expect(page.getByTestId('needs-you')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-home-waiting')).toHaveCount(0);
  });

  test('an item for today is kept over a restart, and checking it off counts it out', async () => {
    const { page } = app;
    await page.getByTestId('my-work-add-title').fill('Reply to the printer');
    await page.getByTestId('my-work-add').click();
    const today = page.getByTestId('today');
    await expect(today).toContainText('1 open');

    await page.reload();
    await waitConnected(page);
    await openHome(page);
    await expect(today).toContainText('Reply to the printer');
    await today.getByRole('checkbox').click();
    await expect(today).not.toContainText('1 open');
    await expect(today).toContainText('Reply to the printer');
  });

  test('an unsent message stays in the box from one tab to the other and over a visit to a session', async () => {
    const { page } = app;
    await composer(page).type('Plan my week');
    await choosePageTab(page, 'chat');
    await composer(page).expectText('Plan my week');

    await sessionsSidebar(page).open(chatId);
    await composer(page).expectText('');
    await openHome(page);
    await composer(page).expectText('Plan my week');
  });

  test('sending from the overview shows the answer in Chat', async () => {
    const { page } = app;
    await choosePageTab(page, 'overview');
    await composer(page).submit('What is 2 + 2? Reply with just the number.');
    await expectPageTab(page, 'chat');
    await expect(chatThread(page).userMessages()).toContainText('What is 2 + 2?');
    await waitForIdle(page);
    await expect(chatThread(page).assistantMessages().locator('.aui-md')).toHaveText('4');
  });
});

test.describe('§home Needs you', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'permissions-interactive' });
    await useMockByDefault();
    project = await createTauriProject(app.page);
    const chatId = await createTauriChat(app.page, project.projectId);
    await sendMessage(app.page, 'Create a file at /tmp/mf-e2e-test.txt with content "hello"');
    await expect(app.page.getByTestId('chat-permission-gate')).toBeVisible({ timeout: 45_000 });
    await renameChat(chatId, 'Write the file');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the sidebar counts what Home lists, and a row leads to the question', async () => {
    const { page } = app;
    await expect(page.getByTestId('sidebar-home-waiting')).toHaveText('1 waiting');
    await openHome(page);
    const needs = page.getByTestId('needs-you');
    await expect(needs.getByRole('listitem')).toHaveCount(1);
    await expect(needs).toContainText('Write the file');
    await expect(needs).toContainText('Wants to write /tmp/mf-e2e-test.txt');
    await expect(needs).toContainText(project.projectPath.split('/').pop()!);

    await needs.getByRole('button', { name: 'Write the file' }).click();
    await expect(page.getByTestId('chat-permission-gate')).toBeVisible();
  });

  test('answering takes it off both', async () => {
    const { page } = app;
    await page.getByTestId('chat-permission-option-reject-once').click();
    await waitForIdle(page);
    await expect(page.getByTestId('sidebar-home-waiting')).toHaveCount(0);
    await openHome(page);
    await expect(page.getByTestId('needs-you')).toHaveCount(0);
  });
});
