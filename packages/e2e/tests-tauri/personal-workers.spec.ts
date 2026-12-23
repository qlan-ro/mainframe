/**
 * §personal-workers — Settings, Account and workers: pairing a worker by its
 * address, showing its sessions, renaming and removing it, and losing it.
 *
 * The harness runs one daemon, so the paired workers here are addresses whose
 * health check and code exchange the page answers itself (`stubWorker`).
 */
import { test, expect, type Route } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import {
  chooseInRowMenu,
  expectShown,
  localRow,
  openAddWorker,
  openWorkers,
  pairWorker,
  stubWorker,
  workerRow,
} from '../helpers/tauri/workers.js';

const HOST = '127.0.0.1:58202';
const ORIGIN = `http://${HOST}`;
/** What a worker that answers says about itself, with and without a provider installed. */
const ANSWERS = /Connected|No AI provider/;

// Each test takes over the worker the previous one paired.
test.describe.configure({ mode: 'serial' });

test.describe('§personal-workers', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('the account button opens the workers, with this machine connected', async () => {
    const { page } = app;
    await page.getByTestId('sidebar-account').click();
    await expect(page.getByTestId('settings-pane-account')).toBeVisible();
    await expect(localRow(page)).toContainText('This Mac');
    await expect(localRow(page)).toContainText(ANSWERS);
    // The only worker is the one on show, so its row has nothing to offer.
    await expect(page.getByTestId('worker-row-local-menu')).toHaveCount(0);
  });

  test('Add worker goes from the address to the code and back, and Cancel pairs nothing', async () => {
    const { page } = app;
    const host = '127.0.0.1:58201';
    await stubWorker(page, `http://${host}`);
    await openAddWorker(page);
    await page.getByTestId('daemon-add-url').fill(`http://${host}`);
    await page.getByTestId('daemon-add-verify').click();
    await expect(page.getByTestId('daemon-add-reachable')).toContainText('9.9.9');

    await page.getByTestId('daemon-add-continue').click();
    await expect(page.getByTestId('daemon-pair-code')).toBeVisible();
    await expect(page.getByTestId('daemon-add-name')).toBeVisible();
    await expect(page.getByTestId('daemon-add-device')).toBeVisible();

    await page.getByTestId('daemon-add-back').click();
    await expect(page.getByTestId('daemon-add-url')).toBeVisible();
    await expect(page.getByTestId('daemon-pair-code')).toHaveCount(0);

    await page.getByTestId('daemon-add-cancel').click();
    await expect(page.getByTestId('daemon-add-url')).toHaveCount(0);
    await expect(workerRow(page, host)).toHaveCount(0);
  });

  test('an address that doesn’t answer offers Retry and no way on', async () => {
    const { page } = app;
    // Aborted in the page: a really refused connection also upsets Chromium's polls of the local daemon.
    const dead = 'http://127.0.0.1:59991';
    await page.route(`${dead}/**`, (route) => route.abort('connectionrefused'));
    await openAddWorker(page);
    await page.getByTestId('daemon-add-url').fill(dead);
    await page.getByTestId('daemon-add-verify').click();

    await expect(page.getByTestId('daemon-add-unreachable')).toContainText("Couldn't reach this URL");
    await expect(page.getByTestId('daemon-add-retry')).toBeVisible();
    await expect(page.getByTestId('daemon-add-continue')).toHaveCount(0);
    await page.getByTestId('daemon-add-cancel').click();
    await expect(page.getByTestId('daemon-add-url')).toHaveCount(0);
  });

  test('pairing says "Paired", then shows the new worker', async () => {
    const { page } = app;
    await stubWorker(page, ORIGIN);
    await pairWorker(page, ORIGIN);
    await expect(page.getByTestId('daemon-add-confirm')).toHaveText('Paired');
    await expect(page.getByTestId('daemon-add-confirm')).toHaveCount(0);

    await openWorkers(page);
    await expectShown(workerRow(page, HOST));
    await expect(workerRow(page, HOST)).toContainText(ANSWERS);
    await expect(localRow(page)).not.toContainText('Its sessions show in the sidebar');
  });

  test('showing this machine’s sessions brings its projects back', async () => {
    const { page } = app;
    await chooseInRowMenu(page, localRow(page), 'show');
    // Its last session comes up, which leaves Settings.
    await expect(sessionsSidebar(page).row(chatId)).toHaveAttribute('data-active', 'true', { timeout: 15_000 });
    await openWorkers(page);
    await expectShown(localRow(page));
  });

  test('a worker that stops answering covers the app until the person returns to this machine', async () => {
    const { page } = app;
    await openWorkers(page);
    await chooseInRowMenu(page, workerRow(page, HOST), 'show');
    await openWorkers(page);
    await expectShown(workerRow(page, HOST));

    const lose = (route: Route) => route.abort();
    await page.route(`${ORIGIN}/health`, lose);
    try {
      await expect(page.getByTestId('daemon-unreachable')).toContainText(HOST, { timeout: 30_000 });
      await page.getByTestId('daemon-unreachable-switchlocal').click();
      await expect(page.getByTestId('daemon-unreachable')).toHaveCount(0);
    } finally {
      await page.unroute(`${ORIGIN}/health`, lose);
    }
    await waitConnected(page, 30_000);
    await expect(sessionsSidebar(page).row(chatId)).toHaveAttribute('data-active', 'true', { timeout: 15_000 });
    await openWorkers(page);
    await expectShown(localRow(page));
  });

  test('renaming a worker changes its row and not which one is on show', async () => {
    const { page } = app;
    await openWorkers(page);
    await chooseInRowMenu(page, workerRow(page, HOST), 'rename');
    await page.getByTestId('daemon-dialog-input').fill('Studio');
    await page.getByTestId('daemon-dialog-confirm').click();
    await expect(page.getByTestId('daemon-dialog-rename')).toHaveCount(0);
    await expect(workerRow(page, HOST)).toContainText('Studio');
    await expectShown(localRow(page));
  });

  test('removing a worker asks first, then leaves this machine alone', async () => {
    const { page } = app;
    await openWorkers(page);
    await chooseInRowMenu(page, workerRow(page, HOST), 'remove');
    await expect(page.getByTestId('daemon-dialog-remove')).toContainText('Studio');
    await page.getByTestId('daemon-dialog-confirm').click();
    await expect(page.getByTestId('daemon-dialog-remove')).toHaveCount(0);
    await expect(workerRow(page, HOST)).toHaveCount(0);
    await expect(localRow(page)).toContainText(ANSWERS);
  });
});
