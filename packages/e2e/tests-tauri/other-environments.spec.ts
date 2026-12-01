import { expect, test, type Page } from '@playwright/test';
import { closeTauriApp, launchTauriApp } from '../fixtures/app-tauri.js';
import { cleanupTauriProject, createTauriChat, createTauriProject } from '../helpers/tauri/setup.js';
import { waitConnected } from '../helpers/tauri/wait.js';

const remote = 'http://127.0.0.1:58202';

async function pairRemote(page: Page) {
  await page.route(`${remote}/health`, (route) => route.fulfill({ json: { version: '9.9.9' } }));
  await page.route(`${remote}/api/auth/confirm`, (route) =>
    route.fulfill({
      json: { success: true, data: { token: 'e2e-fake-token', deviceId: 'e2e-fake-device' } },
    }),
  );
  await page.getByTestId('shell-rail-daemon').click();
  await page.getByTestId('daemon-picker-add').click();
  await page.getByTestId('daemon-add-url').fill(remote);
  await page.getByTestId('daemon-add-verify').click();
  await page.getByTestId('daemon-add-continue').click();
  await page.getByTestId('daemon-pair-code').click();
  await page.keyboard.type('ABC123');
  await page.getByTestId('daemon-add-device').fill('Snapshot Test');
  await page.getByTestId('daemon-add-confirm').click();
  await expect(page.getByTestId('shell-rail-daemon-label')).toHaveText('127');
  await page.getByTestId('shell-rail-daemon').click();
  await page.getByTestId('daemon-row-local').click();
  await waitConnected(page, 30_000);
}

test('opening and refreshing an environment snapshot keeps the current session mounted', async () => {
  const app = await launchTauriApp();
  const { page } = app;
  try {
    const project = await createTauriProject(page);
    try {
      await createTauriChat(page, project.projectId);
      await pairRemote(page);
      const chatId = await createTauriChat(page, project.projectId);
      const shell = await page.getByTestId('app-shell-root').elementHandle();
      const thread = await page.getByTestId('chat-thread').elementHandle();
      let reads = 0;
      await page.route(`${remote}/api/projects`, (route) =>
        route.fulfill({
          json: { success: true, data: [{ id: 'snapshot-project', name: 'Remote project' }] },
        }),
      );
      await page.route(`${remote}/api/chats`, (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [{ id: chatId, projectId: 'snapshot-project', title: `Remote session ${++reads}` }],
          },
        }),
      );

      await page.getByRole('button', { name: 'Other environments' }).press('Enter');
      await expect(page.getByText('Remote session 1')).toBeVisible();
      await page.getByText('Remote session 1').click();
      await page.getByRole('button', { name: 'Refresh' }).click();
      await expect(page.getByText('Remote session 2')).toBeVisible();
      await expect(page.getByTestId('shell-rail-daemon-label')).toHaveText('This Mac');
      expect(await shell.evaluate((node) => node.isConnected)).toBe(true);
      expect(await thread.evaluate((node) => node.isConnected)).toBe(true);
    } finally {
      cleanupTauriProject(project);
    }
  } finally {
    await closeTauriApp(app);
  }
});
