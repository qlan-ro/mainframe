/**
 * §hand-off — the Hand off dialog up to its review: what would go along, and a
 * chat that can't go. Nothing is moved.
 *
 * The harness runs one daemon. The other worker is an address the page sends on
 * to that same daemon, so both sides of the review are the daemon's own.
 */
import { execFileSync } from 'node:child_process';
import { rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { renameChat } from '../helpers/tauri/chats.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { openChats } from '../helpers/tauri/navigation.js';
import { mirrorWorker, pairWorker } from '../helpers/tauri/workers.js';

const HOST = '127.0.0.1:58204';

test.describe('§hand-off', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  const inProject = (name: string) => path.join(project.projectPath, name);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.email=e2e@mainframe.test', '-c', 'user.name=Mainframe E2E', ...args], {
      cwd: project.projectPath,
      stdio: 'pipe',
    });

  async function pairAndReturn(page: Page): Promise<void> {
    await mirrorWorker(page, `http://${HOST}`);
    await pairWorker(page, `http://${HOST}`);
    await openChats(page);
    await expect(page.getByTestId('chat-header-title')).toContainText('Sums');
  }

  /** Opens the dialog and picks the other worker, its project of the same name and the mock provider. */
  async function chooseWorker(page: Page): Promise<void> {
    await page.getByTestId('chat-header-title').click();
    await page.getByTestId('session-action-hand-off').click();
    await page.getByTestId('hand-off-to').click();
    await page.getByRole('option', { name: '127' }).click();
    await page.getByTestId('hand-off-project').click();
    await page.getByTestId(`hand-off-project-${project.projectId}`).click();
    await expect(page.getByTestId('hand-off-provider')).toContainText('Mock');
  }

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging' });
    project = await createTauriProject(app.page);
    git('add', '.');
    git('commit', '-m', 'Add the greeting');
    const chatId = await createTauriChat(app.page, project.projectId);
    await sendMessage(app.page, 'What is 2 + 2? Reply with just the number.');
    await waitForIdle(app.page);
    await renameChat(chatId, 'Sums');
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
    cleanupTauriProject(project);
  });

  test('without another worker, the menu omits hand off', async () => {
    const { page } = app;
    await page.getByTestId('chat-header-title').click();
    await expect(page.getByTestId('sessions-ctx-rename')).toBeVisible();
    await expect(page.getByTestId('session-action-hand-off')).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('the review lists what goes along, warns about secrets and names what stays', async () => {
    const { page } = app;
    writeFileSync(inProject('index.ts'), 'export const greeting = "good evening";\n');
    writeFileSync(inProject('.env'), 'TOKEN=not-a-real-one\n');
    await pairAndReturn(page);
    await chooseWorker(page);
    await page.getByTestId('hand-off-review').click();

    const review = page.getByTestId('hand-off-review-body');
    await expect(review).toContainText('Branch main');
    await expect(review).toContainText('index.ts edited');
    await expect(page.getByTestId('hand-off-secrets')).toContainText('.env would go along');
    await expect(review).toContainText('Your sign-ins and private memory are not copied.');
    await page.getByTestId('hand-off-conversation').click();
    await expect(review).toContainText('What is 2 + 2?');
    await expect(page.getByTestId('hand-off-confirm')).toBeEnabled();

    await page.getByTestId('hand-off-back').click();
    await page.getByTestId('hand-off-cancel').click();
    await expect(page.getByTestId('hand-off-dialog')).toHaveCount(0);
    await expect(page.getByTestId('chat-composer-input')).toBeVisible();
  });

  test('a changed symbolic link stops the review and says why', async () => {
    const { page } = app;
    rmSync(inProject('.env'));
    symlinkSync('index.ts', inProject('shortcut.ts'));
    await chooseWorker(page);
    await page.getByTestId('hand-off-review').click();
    await expect(page.getByTestId('hand-off-problem')).toContainText('A symbolic link changed: shortcut.ts');
    await expect(page.getByTestId('hand-off-review-body')).toHaveCount(0);
    await page.getByTestId('hand-off-cancel').click();
  });
});
