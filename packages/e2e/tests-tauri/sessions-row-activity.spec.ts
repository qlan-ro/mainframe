import { test, expect, type Locator, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { daemonFetch } from '../fixtures/daemon.js';

// The running state can last just one frame before the permission request arrives.
async function waitForRunningSpinner(page: Page, chatId: string, timeout = 10_000): Promise<void> {
  await page.waitForFunction(
    (id) => {
      const row = document.querySelector(`[data-testid="sessions-row"][data-chat-id="${id}"]`);
      const status = row?.querySelector('[data-testid="sessions-row-status"]');
      return status?.getAttribute('data-status') === 'running';
    },
    chatId,
    { timeout, polling: 'raf' },
  );
}

// A new reply can reorder the rows between the pointer check and the click.
async function selectRow(row: Locator): Promise<void> {
  await expect(async () => {
    await row.click();
    await expect(row).toHaveAttribute('data-active', 'true', { timeout: 2_000 });
  }).toPass({ timeout: 20_000, intervals: [500, 1_000, 2_000] });
}

test.describe('§sessions-rows Running + needs-you during a gate-held run', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'permissions-interactive', mockMaxDelayMs: 800 });
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('shows a spinner while the CLI processes, then "Permission" once the permission gate lands', async () => {
    const { page } = app;
    const row = sessionsSidebar(page).row(chatId);
    const status = row.getByTestId('sessions-row-status');

    await page.mouse.move(0, 0);
    await page.getByTestId('chat-composer-input').focus();
    await expect(status).toHaveAttribute('data-status', 'idle');

    await sendMessage(page, 'Create a file at /tmp/mf-e2e-test.txt with content "hello"');
    await waitForRunningSpinner(page, chatId);

    await page.locator('[data-testid="chat-permission-gate"]').waitFor({ timeout: 45_000 });
    await expect(status).toHaveAttribute('data-status', 'needs-you', { timeout: 5_000 });
    await expect(status).toHaveText('Permission');

    await page.locator('[data-testid="chat-permission-option-reject-once"]').click();
    await waitForIdle(page, 60_000);
    await expect(status).toHaveAttribute('data-status', 'idle', { timeout: 10_000 });
  });
});

test.describe('§sessions-rows Unread title + copy session id', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatIdA: string;
  let chatIdB: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging', mockMaxDelayMs: 800 });
    project = await createTauriProject(app.page);
    // Create A last so sending from it leaves B in place for the next click.
    chatIdB = await createTauriChat(app.page, project.projectId, 'acceptEdits');
    chatIdA = await createTauriChat(app.page, project.projectId, 'acceptEdits');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('marks the row unread once a response lands while a different chat is active, and clears it on reselect', async () => {
    const { page } = app;
    const sidebar = sessionsSidebar(page);
    const rowA = sidebar.row(chatIdA);
    const rowB = sidebar.row(chatIdB);
    const titleA = rowA.getByTestId('sessions-row-title');

    await selectRow(rowA);

    await sendMessage(page, 'What is 2 + 2? Reply with just the number.');
    await selectRow(rowB);

    await expect(titleA).toHaveAttribute('data-unread', 'true', { timeout: 45_000 });

    await selectRow(rowA);
    await expect(titleA).not.toHaveAttribute('data-unread', { timeout: 10_000 });
  });

  test('copy-session-id appears once the chat has a claudeSessionId, and copies it to the clipboard', async () => {
    const { page } = app;
    const rowA = sessionsSidebar(page).row(chatIdA);

    const chatRes = await daemonFetch(`/api/chats/${chatIdA}`);
    const chatBody = (await chatRes.json()) as { data?: { claudeSessionId?: string } };
    const claudeSessionId = chatBody.data?.claudeSessionId;
    test.skip(!claudeSessionId, 'chat has no claudeSessionId yet (recording did not emit onInit) — nothing to copy');
    if (!claudeSessionId) return;

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

    await selectRow(rowA);
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('search-palette-input').fill('>copy session id');
    const copyItem = page.getByTestId('search-palette-command-row-copy-session-id');
    await expect(copyItem).toBeVisible({ timeout: 5_000 });
    await copyItem.click();

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe(claudeSessionId);
  });
});
