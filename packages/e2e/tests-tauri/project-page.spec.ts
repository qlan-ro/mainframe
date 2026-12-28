import { unfoldProject } from '../helpers/tauri/projects.js';
import path from 'node:path';
/** §project-page — a project's page: which tab it starts on, what its overview lists, and its conversation. */
import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { seedChat } from '../helpers/tauri/chats.js';
import { chatThread, composer, sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { choosePageTab, expectPageTab, openProjectPage } from '../helpers/tauri/pages.js';
import {
  createTauriProject,
  cleanupTauriProject,
  useMockByDefault,
  type TauriProject,
} from '../helpers/tauri/setup.js';
import { openChats } from '../helpers/tauri/navigation.js';
import { seedTask } from '../helpers/tauri/todos.js';
import { waitForIdle } from '../helpers/tauri/wait.js';

test.describe('§project-page', () => {
  let app: TauriAppFixture;
  let empty: TauriProject;
  let busy: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging' });
    await useMockByDefault();
    empty = await createTauriProject(app.page);
    busy = await createTauriProject(app.page);
    await seedTask(busy.projectId, 'Oil the hinges');
    chatId = await seedChat(busy.projectId, 'Hinge research');
  });

  test.afterAll(async () => {
    cleanupTauriProject(empty);
    cleanupTauriProject(busy);
    await closeTauriApp(app);
  });

  test('a project with nothing in it starts on Chat, one with a task on Overview', async () => {
    const { page } = app;
    await openProjectPage(page, empty.projectId);
    await expectPageTab(page, 'chat');
    await openProjectPage(page, busy.projectId);
    await expectPageTab(page, 'overview');
    await expect(page.getByTestId('project-overview')).toBeVisible();
  });

  test('the overview lists the project’s tasks and sessions, and says that nothing waits', async () => {
    const { page } = app;
    await openProjectPage(page, busy.projectId);
    await expect(page.getByTestId('needs-you')).toContainText('Nothing needs you right now.');
    await expect(page.getByTestId('project-tasks')).toContainText('Oil the hinges');
    await expect(page.getByTestId('project-tasks-all')).toHaveText('All tasks');
    await unfoldProject(page, busy.projectId);
    await expect(sessionsSidebar(page).row(chatId)).toContainText('Hinge research');
  });

  test('its tasks lead to the Tasks page, narrowed to the project', async () => {
    const { page } = app;
    await openProjectPage(page, busy.projectId);
    await page.getByTestId('project-tasks-all').click();
    await expect(page.getByTestId('tasks-board')).toContainText('Oil the hinges');
    await expect(page.getByTestId('tasks-filter-remove-project')).toContainText(path.basename(busy.projectPath));
    await openChats(page);
    await expectPageTab(page, 'overview');
  });

  test('an unsent message is kept while another project is open', async () => {
    const { page } = app;
    await openProjectPage(page, busy.projectId);
    await composer(page).type('How do hinges work?');
    await openProjectPage(page, empty.projectId);
    await composer(page).expectText('');
    await openProjectPage(page, busy.projectId);
    await expectPageTab(page, 'overview');
    await composer(page).expectText('How do hinges work?');
  });

  test('sending from the overview shows the answer in Chat, and Overview is one click back', async () => {
    const { page } = app;
    await openProjectPage(page, busy.projectId);
    await expectPageTab(page, 'overview');
    await composer(page).submit('What is 2 + 2? Reply with just the number.');
    await expectPageTab(page, 'chat');
    await waitForIdle(page);
    await expect(chatThread(page).assistantMessages().locator('.aui-md')).toHaveText('4');

    await choosePageTab(page, 'overview');
    await expect(page.getByTestId('project-overview')).toBeVisible();
    await expect(page.getByTestId('project-activity').getByRole('listitem')).toHaveCount(0);
    await expect(sessionsSidebar(page).row(chatId)).toBeVisible();
  });

  test('the session opens from the sidebar', async () => {
    const { page } = app;
    await sessionsSidebar(page).open(chatId);
    await expect(page.getByTestId('chat-header-title')).toContainText('Hinge research');
  });
});
