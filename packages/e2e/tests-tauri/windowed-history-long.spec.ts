import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { OLDER_PAGE_CONTAINERS, WINDOWED_RECORDING_KEY, windowedCount } from '../fixtures/windowed-history.js';
import { HistoryWire, seedWindowedHistory } from '../helpers/tauri/windowed-history.js';
import { cleanupHeadlessProject } from '../helpers/tauri/headless-chat.js';
import { unfoldProject } from '../helpers/tauri/projects.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { openRow, openWork, toolRow } from '../helpers/tauri/transcript.js';

const OLDER_PAGES = 19;

test.describe('a long loaded history', () => {
  let seed: Awaited<ReturnType<typeof seedWindowedHistory>>;
  let app: TauriAppFixture;
  const wire = new HistoryWire();
  test.beforeAll(async () => {
    seed = await seedWindowedHistory();
    app = await launchTauriApp({
      dataDir: seed.dataDir,
      recordingKey: WINDOWED_RECORDING_KEY,
      recordingsDir: seed.recordingsDir,
      beforeNavigate: (page) => wire.install(page),
    });
  });
  test.afterAll(async () => {
    await closeTauriApp(app);
    if (seed) {
      cleanupHeadlessProject(seed.project);
      rmSync(seed.recordingsDir, { recursive: true, force: true });
    }
  });
  test.beforeEach(async () => {
    await app.page.reload();
    await unfoldProject(app.page, seed.project.projectId);
    await sessionsSidebar(app.page).row(seed.chatId).click();
    await expect(app.page.getByText('Needle turn 249', { exact: true })).toBeInViewport();
  });

  test('keeps selection and Quote usable with hundreds of messages loaded', async () => {
    const page = app.page;
    const list = page.getByTestId('chat-message-list');
    for (let pages = 1; pages <= OLDER_PAGES; pages++) {
      await page.getByTestId('chat-load-earlier').click();
      await expect(list).toHaveAttribute('data-loaded-count', String(windowedCount(pages)));
    }
    await page.getByTestId('chat-thread-viewport').hover();
    await page.mouse.wheel(0, -500);
    await page.getByTestId('chat-scroll-to-bottom').click();
    // Back at the end, all but the newest page is let go.
    await expect(list).toHaveAttribute('data-loaded-count', String(OLDER_PAGE_CONTAINERS));
    const tail = page.getByText('Needle turn 249', { exact: true });
    await expect(tail).toBeVisible();
    await openWork(page);
    await tail.click({ clickCount: 3 });
    // Past the turn's work row, to the first text under it.
    for (let line = 0; line < 3; line++) await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('Needle turn 249');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('History response 249');
    await tail.click({ clickCount: 3 });
    await expect(page.getByTestId('chat-selection-quote')).toBeVisible();
    await page.getByTestId('chat-selection-quote').click();
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('');
  });

  test('keeps an opened tool and its fetched full output across a jump to the oldest turns', async () => {
    const page = app.page;
    let fetches = 0;
    const endpoint = '**/api/chats/*/tool-result/*';
    await page.route(endpoint, (route) => {
      fetches++;
      return route.fulfill({ json: { success: true, data: { content: 'Full output landmark' } } });
    });
    await openWork(page);
    const initial = toolRow(page, 'Read').last();
    const messageId = await initial.locator('xpath=ancestor::*[@data-message-id][1]').getAttribute('data-message-id');
    expect(messageId).toBeTruthy();
    const message = page.locator(`[data-message-id="${messageId}"]`);
    const card = toolRow(message, 'Read').last();
    await openRow(card);
    await expect(card).toHaveAttribute('data-state', 'open');
    await card.getByTestId('tool-result-expand-toggle').click();
    await expect(card.getByTestId('tool-result-expand-collapse')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('thread-find-input').fill('ancient landmark');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    await page.getByTestId('thread-find-next').click();
    await expect(
      page.getByTestId('chat-thread-viewport').getByText('Needle turn 2 ancient landmark', { exact: true }),
    ).toBeVisible();
    await expect(card).not.toBeInViewport();
    const pages = wire.pageRequests;
    await page.getByTestId('thread-find-input').fill('Tool summary 249/3');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    await page.getByTestId('thread-find-next').click();
    await expect(card).toHaveAttribute('data-state', 'open');
    await expect(card.getByTestId('tool-result-expand-collapse')).toBeVisible();
    await expect(card.getByText('Full output landmark', { exact: true })).toBeVisible();
    expect(fetches).toBe(1);
    expect(wire.pageRequests).toBe(pages);
    await page.unroute(endpoint);
  });
});

test('an older daemon sends the whole transcript and Find explains why search is unavailable', async () => {
  const seed = await seedWindowedHistory();
  const wire = new HistoryWire();
  wire.legacy = true;
  let app: TauriAppFixture | undefined;
  try {
    app = await launchTauriApp({
      dataDir: seed.dataDir,
      recordingKey: WINDOWED_RECORDING_KEY,
      recordingsDir: seed.recordingsDir,
      beforeNavigate: (page) => wire.install(page),
    });
    const page = app.page;
    await unfoldProject(page, seed.project.projectId);
    await sessionsSidebar(page).row(seed.chatId).click();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', '501');
    await expect(page.getByText('Needle turn 249', { exact: true })).toBeInViewport();
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('thread-find-input').fill('ancient landmark');
    const bar = page.getByTestId('find-bar');
    await expect(bar.getByRole('alert')).toHaveText('Update Mainframe on the worker to search here');
    await expect(bar).toContainText('No results in messages');
    await expect(bar.getByTestId('thread-find-next')).toBeDisabled();
    expect(wire.pageRequests).toBe(0);
  } finally {
    if (app) await closeTauriApp(app);
    cleanupHeadlessProject(seed.project);
    rmSync(seed.recordingsDir, { recursive: true, force: true });
  }
});
