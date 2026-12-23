import { expect, type Locator, type Page, type Route } from '@playwright/test';
import { DAEMON_BASE, fetchRoute } from '../../fixtures/daemon.js';
import { openView } from './navigation.js';

/** Settings, Account and workers: where a person's own workers are paired, shown and removed. */
export async function openWorkers(page: Page): Promise<void> {
  await openView(page, 'settings');
  await page.getByTestId('settings-nav-account').click();
  await expect(page.getByTestId('settings-pane-account')).toBeVisible();
}

export const localRow = (page: Page): Locator => page.getByTestId('worker-row-local');

/** A paired worker's row, by its address: the id is made up while pairing. */
export const workerRow = (page: Page, host: string): Locator =>
  page.locator('[data-slot="item"][data-testid^="worker-row-"]:not([data-testid="worker-row-local"])').filter({
    hasText: host,
  });

/** The picker on a settings page about one worker. It names the one in use, once there is more than one. */
async function openWorkerPicker(page: Page): Promise<Locator> {
  await openView(page, 'settings');
  await page.getByTestId('settings-nav-notifications').click();
  return page.getByTestId('settings-worker');
}

export async function expectInUse(page: Page, label: string): Promise<void> {
  await expect(await openWorkerPicker(page)).toHaveText(label, { timeout: 10_000 });
}

/** Switches the app to another worker. Settings stays open. */
export async function switchWorker(page: Page, label: string): Promise<void> {
  await (await openWorkerPicker(page)).click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await expectInUse(page, label);
}

type WorkerAction = 'rename' | 'remove';

export async function chooseInRowMenu(page: Page, row: Locator, action: WorkerAction): Promise<void> {
  const id = await row.getAttribute('data-testid');
  await row.hover();
  await page.getByTestId(`${id}-menu`).click();
  await page.getByTestId(`${id}-${action}`).click();
  await expect(page.getByTestId(`${id}-${action}`)).toHaveCount(0);
}

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/** Answers for a worker that isn't there: its health check and the exchange of a pairing code for a token. */
export async function stubWorker(page: Page, origin: string): Promise<void> {
  await page.route(`${origin}/health`, (route) => json(route, { version: '9.9.9' }));
  await page.route(`${origin}/api/auth/confirm`, (route) =>
    json(route, { success: true, data: { token: 'e2e-token', deviceId: 'e2e-device' } }),
  );
}

/** A paired worker that is this run's own daemon under another address: requests are sent on, its WebSocket is not. */
export async function mirrorWorker(page: Page, origin: string): Promise<void> {
  await page.route(`${origin}/api/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await fetchRoute(route, `${DAEMON_BASE}${pathname}${search}`);
    await route.fulfill({ response });
  });
  await stubWorker(page, origin);
}

/** Add worker, up to the first thing it asks. In a browser there is no SSH, so that is the worker's address. */
export async function openAddWorker(page: Page): Promise<void> {
  await openWorkers(page);
  await page.getByTestId('worker-add').click();
  await expect(page.getByTestId('daemon-add-url')).toBeVisible();
}

/** Fills the pairing dialog in and presses Pair. The dialog then shows "Paired" and closes itself. The app stays on the worker it was on. */
export async function pairWorker(page: Page, origin: string): Promise<void> {
  await openAddWorker(page);
  await page.getByTestId('daemon-add-url').fill(origin);
  await page.getByTestId('daemon-add-verify').click();
  await page.getByTestId('daemon-add-continue').click();
  await page.getByTestId('daemon-pair-code').click();
  await page.keyboard.type('ABC123');
  await page.getByTestId('daemon-add-device').fill('E2E device');
  await page.getByTestId('daemon-add-confirm').click();
}

export async function renameWorker(page: Page, host: string, name: string): Promise<void> {
  await chooseInRowMenu(page, workerRow(page, host), 'rename');
  await page.getByTestId('daemon-dialog-input').fill(name);
  await page.getByTestId('daemon-dialog-confirm').click();
  await expect(page.getByTestId('daemon-dialog-rename')).toHaveCount(0);
}
