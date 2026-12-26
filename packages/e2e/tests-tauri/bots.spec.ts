/** §bots — a private bot from its creation to its conversation, and the settings only a project's coordinator has. */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { chatThread, composer } from '../helpers/tauri/page-objects.js';
import { openProjectPage } from '../helpers/tauri/pages.js';
import {
  createTauriProject,
  cleanupTauriProject,
  useMockByDefault,
  type TauriProject,
} from '../helpers/tauri/setup.js';
import { waitConnected, waitForIdle } from '../helpers/tauri/wait.js';

test.describe('§bots', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging' });
    await useMockByDefault();
    project = await createTauriProject(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  const listed = (page: Page, name: string) =>
    page.locator(`[data-testid^="project-bot-${project.projectId}-"]`).filter({ hasText: name });

  async function openBotList(page: Page): Promise<void> {
    await page.getByTestId(`project-home-${project.projectId}`).hover();
    await page.getByTestId(`project-bots-${project.projectId}`).click();
    await expect(page.getByTestId('project-bots')).toBeVisible();
  }

  async function openCoordinatorSettings(page: Page): Promise<void> {
    await openProjectPage(page, project.projectId);
    await page.getByTestId('chat-header-project-settings').click();
    await page.getByTestId('project-settings-bots').click();
    const bots = page.getByTestId('project-bots');
    await bots
      .getByTestId(/^bot-row-/)
      .filter({ has: page.getByText('Coordinator', { exact: true }) })
      .getByRole('button')
      .click();
    await expect(page.getByTestId('coordinator-settings')).toBeInViewport();
  }

  test('a new bot needs a name, and then joins the project’s list', async () => {
    const { page } = app;
    await openBotList(page);
    await expect(page.getByRole('list', { name: 'Your bots' })).toHaveCount(0);
    await page.getByTestId(`project-new-bot-${project.projectId}`).click();
    const create = page.getByTestId('bot-create');
    await expect(create).toBeDisabled();
    await expect(create).toHaveAccessibleDescription('Fill in the name and provider first');
    await page.getByTestId('bot-name').fill('Librarian');
    await page.getByTestId('bot-instructions').fill('Answer briefly.');
    await page.getByTestId('bot-create').click();
    await expect(page.getByTestId('bot-name')).toHaveCount(0);
    await expect(listed(page, 'Librarian')).toBeVisible();
  });

  test('an idle bot keeps its row only while its conversation is open', async () => {
    const { page } = app;
    await listed(page, 'Librarian').click();
    await expect(page.getByRole('region', { name: 'Conversation with Librarian' })).toBeVisible();
    await expect(page.getByTestId('chat-header-title')).toContainText('Librarian');
    // A bot's chat stays where the bot is.
    await expect(page.getByTestId('session-action-hand-off')).toHaveCount(0);

    await composer(page).submit('What is 2 + 2? Reply with just the number.');
    await waitForIdle(page);
    await expect(chatThread(page).assistantMessages().locator('.aui-md')).toHaveText('4');
    await expect(page.getByTestId('sessions-row')).toContainText('Librarian');
    await openProjectPage(page, project.projectId);
    await expect(page.getByTestId('sessions-row')).toHaveCount(0);
  });

  test('project settings group both private bots', async () => {
    const { page } = app;
    await openProjectPage(page, project.projectId);
    await page.getByTestId('chat-header-project-settings').click();
    await page.getByTestId('project-settings-bots').click();
    const rows = page.getByTestId('project-settings-page').getByTestId(/^bot-row-(?!.*-open$)/);
    await expect(rows).toHaveCount(2);
    await expect(page.getByText('Your bots', { exact: true })).toBeVisible();
    await rows.filter({ hasText: 'Librarian' }).getByRole('button', { name: 'Librarian' }).click();
    await expect(page.getByTestId('bot-edit-instructions')).toHaveValue('Answer briefly.');
    await page.getByTestId('project-settings-back').click();
    await expect(page.getByTestId('project-settings-page')).toHaveCount(0);
  });

  test('the coordinator keeps its instructions and memory over a restart', async () => {
    const { page } = app;
    await openCoordinatorSettings(page);
    for (const [part, text] of [
      ['my-instructions', 'Say when you are guessing.'],
      ['project-memory', 'I work in the mornings.'],
    ] as const) {
      await page.getByTestId(`${part}-edit`).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox').fill(text);
      await dialog.getByTestId(`${part}-save`).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId('coordinator-settings')).toContainText(text);
    }

    await page.reload();
    await waitConnected(page);
    await openCoordinatorSettings(page);
    await expect(page.getByTestId('coordinator-settings')).toContainText('Say when you are guessing.');
    await expect(page.getByTestId('coordinator-settings')).toContainText('I work in the mornings.');
  });

  test('the coordinator can be told never to suggest work for other bots', async () => {
    const { page } = app;
    const section = page.getByTestId('delegation');
    await expect(section).toContainText('Nothing starts until you approve it.');
    await page.getByTestId('delegation-group').click();
    await page.getByTestId('delegation-manual').click();
    await expect(section).toContainText('never suggests work for your other bots');
    await page.getByTestId('project-settings-back').click();
    await openCoordinatorSettings(page);
    await expect(page.getByTestId('delegation-group')).toContainText('Manual');
  });
});
