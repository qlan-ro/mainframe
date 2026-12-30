import { answerBackgroundTasks, backgroundTask, expandActivity } from '../helpers/tauri/activity.js';
import { test, expect } from '@playwright/test';
import { rmSync } from 'node:fs';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { WINDOWED_RECORDING_KEY, windowedCount } from '../fixtures/windowed-history.js';
import { HistoryWire, seedWindowedHistory } from '../helpers/tauri/windowed-history.js';
import { cleanupHeadlessProject, createHeadlessChat } from '../helpers/tauri/headless-chat.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { unfoldProject } from '../helpers/tauri/projects.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { openWork } from '../helpers/tauri/transcript.js';

test.describe('windowed history lifecycle', () => {
  let seed: Awaited<ReturnType<typeof seedWindowedHistory>>;
  let app: TauriAppFixture;
  let other: string;
  const wire = new HistoryWire();

  test.beforeAll(async () => {
    seed = await seedWindowedHistory();
    app = await launchTauriApp({
      dataDir: seed.dataDir,
      recordingKey: WINDOWED_RECORDING_KEY,
      recordingsDir: seed.recordingsDir,
      beforeNavigate: async (page) => {
        other = await createHeadlessChat(seed.project.projectId);
        await wire.install(page);
      },
    });
  });
  test.afterAll(async () => {
    wire.release();
    await closeTauriApp(app);
    if (seed) {
      cleanupHeadlessProject(seed.project);
      rmSync(seed.recordingsDir, { recursive: true, force: true });
    }
  });
  const reopen = async () => {
    await app.page.reload();
    await waitConnected(app.page);
    await unfoldProject(app.page, seed.project.projectId);
    await sessionsSidebar(app.page).row(seed.chatId).click();
    await expect(app.page.getByTestId('chat-message-list')).toHaveAttribute(
      'data-loaded-count',
      String(windowedCount()),
    );
    await expect(app.page.getByTestId('chat-load-earlier')).toBeVisible();
    await expect(app.page.getByText('Needle turn 249', { exact: true })).toBeInViewport();
  };
  test.beforeEach(reopen);

  test('keeps earlier pages across chat switches and a socket reconnect', async () => {
    const page = app.page;
    await page.getByTestId('chat-load-earlier').click();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    await sessionsSidebar(page).row(other).click();
    await expect(page.getByTestId('chat-user-message')).toHaveCount(0);
    const attached = wire.replaysCompleted.get(seed.chatId)!;
    await sessionsSidebar(page).row(seed.chatId).click();
    await wire.waitForReplay(seed.chatId, attached);
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    const completed = wire.replaysCompleted.get(seed.chatId)!;
    await wire.disconnect();
    await wire.waitForReplay(seed.chatId, completed);
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    const pages = wire.pageRequests;
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('thread-find-input').fill('Needle turn 234');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    await page.getByTestId('thread-find-next').click();
    await expect(page.getByTestId('chat-thread-viewport').getByText('Needle turn 234', { exact: true })).toBeVisible();
    expect(wire.pageRequests).toBe(pages);
  });

  test('returns to the newest window after daemon resync', async () => {
    const page = app.page;
    await page.getByTestId('chat-load-earlier').click();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    const completed = wire.replaysCompleted.get(seed.chatId)!;
    wire.resync(seed.chatId);
    await wire.waitForReplay(seed.chatId, completed);
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount()));
    await expect(page.getByText('Needle turn 249', { exact: true })).toBeVisible();
    await expect(page.getByText('Needle turn 234', { exact: true })).toHaveCount(0);
  });

  test('keeps opened rows on prepend and opens an unloaded find target', async () => {
    const page = app.page;
    await openWork(page);
    const recent = page.locator('[data-testid^="chat-row-"][data-testid$="-toggle"]').last();
    const testId = await recent.getAttribute('data-testid');
    expect(testId).toBeTruthy();
    await recent.click();
    await expect(page.getByTestId(testId!)).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('chat-load-earlier').click();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('thread-find-input').fill('Tool summary 2/0');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    await page.getByTestId('thread-find-next').click();
    await expect(page.getByTestId('chat-thread-viewport').getByText('Tool summary 2/0', { exact: true })).toBeVisible();
    await expect(page.getByTestId(testId!)).not.toBeInViewport();
    const pages = wire.pageRequests;
    await page.getByTestId('thread-find-input').fill('Tool summary 249/0');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    await page.getByTestId('thread-find-next').click();
    await expect(page.getByTestId(testId!)).toHaveAttribute('aria-expanded', 'true');
    expect(wire.pageRequests).toBe(pages);
  });

  test('Activity loads one earlier page without losing the bottom pin', async () => {
    const page = app.page;
    // Activity stands in the panel only with something to list.
    await answerBackgroundTasks(page, [backgroundTask('monitor', 'other', 'window-tool-244-1')]);
    await reopen();
    const toggle = page.getByTestId('right-column-toggle');
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
    await expandActivity(page);
    // The rest of the history sits behind the open-ended Earlier group.
    await page.getByTestId('session-panel-activity-earlier').click();
    const load = page.getByTestId('session-panel-load-earlier');
    await expect(load).toBeVisible();
    const viewport = page.getByTestId('chat-thread-viewport');
    const bottomDistance = () => viewport.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
    await expect.poll(bottomDistance).toBeLessThan(2);
    const before = wire.pageRequests;
    await load.click();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    expect(wire.pageRequests).toBe(before + 1);
    await expect.poll(bottomDistance).toBeLessThan(2);
    await expect(load).toBeEnabled();
  });
});
