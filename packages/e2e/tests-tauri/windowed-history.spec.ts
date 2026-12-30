import { test, expect, type Locator } from '@playwright/test';
import { rmSync } from 'node:fs';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { WINDOWED_RECORDING_KEY, windowedCount } from '../fixtures/windowed-history.js';
import { seedWindowedHistory, HistoryWire } from '../helpers/tauri/windowed-history.js';
import { cleanupHeadlessProject } from '../helpers/tauri/headless-chat.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { unfoldProject } from '../helpers/tauri/projects.js';
import { waitConnected } from '../helpers/tauri/wait.js';

async function stableBox(row: Locator) {
  const sampled: { row?: { id: string; y: number } } = {};
  await expect(async () => {
    const handle = await row.elementHandle({ timeout: 500 });
    try {
      await handle.waitForElementState('stable', { timeout: 500 });
      const box = await handle.boundingBox();
      const id = await handle.getAttribute('data-message-id');
      if (!box || !id) throw new Error('Anchor row has no layout box or message ID');
      sampled.row = { id, y: box.y };
    } finally {
      await handle.dispose();
    }
  }).toPass({ timeout: 5000 });
  if (!sampled.row) throw new Error('Anchor row could not be measured');
  return sampled.row;
}

test.describe('windowed transcript history', () => {
  let seeded: Awaited<ReturnType<typeof seedWindowedHistory>>;
  let app: TauriAppFixture;
  const wire = new HistoryWire();
  test.beforeAll(async () => {
    seeded = await seedWindowedHistory();
    app = await launchTauriApp({
      recordingKey: WINDOWED_RECORDING_KEY,
      recordingsDir: seeded.recordingsDir,
      dataDir: seeded.dataDir,
    });
    await wire.install(app.page);
  });
  test.afterAll(async () => {
    wire.release();
    await closeTauriApp(app);
    if (seeded) {
      cleanupHeadlessProject(seeded.project);
      rmSync(seeded.recordingsDir, { recursive: true, force: true });
    }
  });
  test.beforeEach(async () => {
    wire.release();
    wire.pageRequests = 0;
    wire.aroundRequests = 0;
    wire.resumeBytes = 0;
    await app.page.reload();
    await waitConnected(app.page);
    await unfoldProject(app.page, seeded.project.projectId);
    await sessionsSidebar(app.page).row(seeded.chatId).click();
    await expect(app.page.getByTestId('chat-load-earlier')).toBeVisible();
    await expect(app.page.getByTestId('chat-thread-loading')).toHaveCount(0);
    await expect(app.page.getByText('Needle turn 249', { exact: true })).toBeInViewport();
  });

  test('opens the newest window and keeps the full transcript off the wire', async () => {
    const page = app.page;
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount()));
    await expect(page.getByText('Needle turn 249', { exact: true })).toBeVisible();
    await expect(page.getByText('Needle turn 2 ancient landmark', { exact: true })).toHaveCount(0);
    expect(wire.pageRequests).toBe(0);
    expect(wire.resumeBytes).toBeLessThan(3_000_000);
  });

  test('holds the reading position on prepend and never chains pages', async () => {
    const page = app.page;
    wire.holdPage = true;
    const viewport = page.getByTestId('chat-thread-viewport');
    await viewport.focus();
    await page.keyboard.press('Home');
    await expect.poll(() => wire.pageRequests).toBe(1);
    await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBeLessThan(1);
    await expect(page.getByText('Needle turn 243', { exact: true })).toBeInViewport();
    const anchor = await viewport.locator('[data-message-id]').evaluateAll((messages) => {
      const viewport = messages[0]!.closest('[data-mf-chat-thread]')!;
      const top = viewport.getBoundingClientRect().top;
      const node = messages.find((message) => message.getBoundingClientRect().bottom > top)! as HTMLElement;
      return { id: node.dataset.messageId!, top: node.getBoundingClientRect().top };
    });
    wire.release();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    await expect(page.getByTestId('chat-history-boundary')).toHaveAttribute('aria-busy', 'false');
    const after = await viewport
      .locator(`[data-message-id="${anchor.id}"]`)
      .evaluate((node) => node.getBoundingClientRect().top);
    expect(Math.abs(after - anchor.top)).toBeLessThan(2);
    expect(wire.pageRequests).toBe(1);
  });

  test('find counts the whole chat, loads around the match on step, and excludes tool output', async () => {
    const page = app.page;
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByTestId('thread-find-input').fill('ancient landmark');
    await expect(page.getByTestId('find-bar')).toContainText('1 of 1');
    expect(wire.pageRequests).toBe(0);
    await page.getByTestId('thread-find-next').click();
    await expect(page.getByTestId('chat-thread-viewport').getByText('Needle turn 2 ancient landmark', { exact: true })).toBeVisible();
    expect(wire.aroundRequests).toBe(1);
    expect(wire.pageRequests).toBe(0);
    await page.getByTestId('thread-find-input').fill('Needle turn');
    await expect(page.getByTestId('find-bar')).toContainText('of 250');
    await page.getByTestId('thread-find-input').fill('hidden-output-token');
    await expect.poll(() => wire.searchTotals.get('hidden-output-token')).toBe(0);
    await expect(page.getByTestId('find-bar')).toContainText('No results in messages');
    await expect(page.getByTestId('thread-find-next')).toBeDisabled();
  });

  test('keeps the anchor stable from the explicit page click through the loading state', async () => {
    const page = app.page;
    const viewport = page.getByTestId('chat-thread-viewport');
    await viewport.evaluate((node) => {
      node.scrollTop = 0;
    });
    const earlier = page.getByTestId('chat-load-earlier');
    await earlier.scrollIntoViewIfNeeded();
    await expect(earlier).toBeInViewport({ ratio: 1 });
    const anchor = page
      .getByTestId('chat-user-message')
      .filter({ has: page.getByText('Needle turn 243', { exact: true }) });
    await expect(anchor).toBeVisible();
    const before = await stableBox(anchor);
    wire.holdPage = true;
    await earlier.click();
    await expect.poll(() => wire.pageRequests).toBe(1);
    await expect(page.getByTestId('chat-history-boundary')).toHaveAttribute('aria-busy', 'true');
    const sameRow = page.locator(`[data-message-id="${before.id}"]`);
    const loading = await stableBox(sameRow);
    expect(Math.abs(loading.y - before.y)).toBeLessThan(2);
    wire.release();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    await expect(page.getByTestId('chat-history-boundary')).toHaveAttribute('aria-busy', 'false');
    await expect
      .poll(async () => {
        const after = await sameRow.boundingBox();
        return after ? Math.abs(after.y - before.y) : Infinity;
      })
      .toBeLessThan(2);
    expect(wire.pageRequests).toBe(1);
  });

  test('respects upward wheel input right after a page was added above', async () => {
    const page = app.page;
    const viewport = page.getByTestId('chat-thread-viewport');
    await viewport.hover();
    await viewport.focus();
    wire.holdPage = true;
    await page.keyboard.press('Home');
    await expect.poll(() => wire.pageRequests).toBe(1);
    wire.release();
    await expect(page.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', String(windowedCount(1)));
    const anchor = page.getByText('Needle turn 243', { exact: true });
    const before = await anchor.boundingBox();
    expect(before).not.toBeNull();
    await page.mouse.wheel(0, -20);
    await expect(page.getByTestId('chat-history-boundary')).toHaveAttribute('aria-busy', 'false');
    await expect.poll(async () => (await anchor.boundingBox())!.y - before!.y).toBeCloseTo(20, 0);
  });
});
