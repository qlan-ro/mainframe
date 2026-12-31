import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { openWork, toolRow } from '../helpers/tauri/transcript.js';

// Find expects twelve matches for "deliberately" behind the read-more clamp.
const LONG_TEXT = Array.from(
  { length: 12 },
  () => 'This is a deliberately long sentence for the read-more clamp test.',
).join(' ');

const UNBREAKABLE = 'A'.repeat(200);
const LINKS = [`https://example.com/${'segment'.repeat(10)}`, 'https://two.test/', 'https://three.test/'];
const OVERFLOW_TEXT = [
  UNBREAKABLE,
  `/Users/dev/${'deeply-nested-directory/'.repeat(4)}file.ts`,
  `\`${'x'.repeat(80)}\``,
  ...LINKS,
].join(' ');

async function scrollViewportToTop(page: Page): Promise<void> {
  await page.getByTestId('chat-thread-viewport').evaluate((el) => {
    el.scrollTop = 0;
  });
}

// Later tests use turns sent by earlier tests, so retries must replay the group.
test.describe.configure({ mode: 'serial' });

test.describe('§transcript — thread turn', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('read-more toggle clamps text over 600 characters and expands/collapses on click', async () =>
    checkReadMore(app.page));
  test('assistant reply renders markdown (bold list) and a Bash row', async () => checkReply(app.page));
  test('assistant message action bar: copy sets the copied state, More exports Markdown, timestamp renders', async () =>
    checkActionBar(app.page));
  test("the time's tooltip has the full date and what the reply took", async () => checkTimeDetail(app.page));
  test("the user's own message has a footer, and the conversation opens with its time", async () =>
    checkFooters(app.page));
  test('scroll-to-bottom button appears when scrolled up and returns to the tail on click', async () =>
    checkScrollButton(app.page));
  test('find-in-chat (⌘F): opens, counts matches, cycles with Enter/Shift+Enter, closes with Escape', async () =>
    checkFind(app.page));
  test('a long unbreakable token wraps inside the user bubble instead of painting outside it', async () =>
    checkWrapping(app.page));
  test('Tab goes from a link to its Copy, to the next link and on', async () => checkLinkOrder(app.page));
});

async function checkReadMore(page: Page) {
  await sendMessage(page, LONG_TEXT);
  await waitForIdle(page, 60_000);

  const toggle = page.getByTestId('chat-user-readmore-toggle');
  await toggle.waitFor({ timeout: 10_000 });
  await expect(toggle).toHaveText('Read more');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await expect(toggle).toHaveText('Show less');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  await toggle.click();
  await expect(toggle).toHaveText('Read more');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
}

async function checkReply(page: Page) {
  await sendMessage(page, "Use the Bash tool to run 'ls' and show me the files.");
  await waitForIdle(page, 90_000);

  await openWork(page);
  await expect(toolRow(page, 'Bash').first()).toBeVisible();

  const lastAssistant = page.getByTestId('chat-assistant-message').last();
  await expect(lastAssistant.locator('strong').filter({ hasText: 'CLAUDE.md' })).toBeVisible();
}

async function checkActionBar(page: Page) {
  const lastAssistant = page.getByTestId('chat-assistant-message').last();

  await lastAssistant.hover();
  const copyBtn = lastAssistant.getByTestId('chat-message-copy');
  await expect(copyBtn).toBeVisible();
  await expect(copyBtn).not.toHaveAttribute('data-copied', 'true');
  await copyBtn.click();
  await expect(copyBtn).toHaveAttribute('data-copied', 'true', { timeout: 5_000 });

  const moreBtn = lastAssistant.getByTestId('chat-message-more');
  await moreBtn.click();
  const exportItem = page.getByTestId('chat-message-export');
  await expect(exportItem).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), exportItem.click()]);
  expect(download.suggestedFilename()).toMatch(/^message-\d+\.md$/);

  const timestamp = lastAssistant.getByTestId('chat-message-timestamp');
  await expect(timestamp).toBeVisible();
  await expect(timestamp).toHaveText(/^\d{1,2}:\d{2}\s?(AM|PM)$/i);
}

async function checkTimeDetail(page: Page) {
  await page.getByTestId('chat-assistant-message').last().getByTestId('chat-message-timestamp').hover();
  const detail = page.getByTestId('chat-message-time-detail').first();
  await expect(detail).toContainText(String(new Date().getFullYear()));
  await expect(detail).toContainText(/Took (\d+s|\d+m \d{2}s|\d+h \d{2}m)/);
}

async function checkFooters(page: Page) {
  const message = page.getByTestId('chat-user-message').last();
  await message.hover();
  await expect(message.getByTestId('chat-message-copy')).toBeVisible();
  await expect(message.getByTestId('chat-message-timestamp')).toBeVisible();
  await scrollViewportToTop(page);
  await expect(page.getByTestId('chat-time-marker').first()).toContainText('Today, ');
  await page.getByTestId('chat-thread-viewport').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
}

async function checkScrollButton(page: Page) {
  const scrollBtn = page.getByTestId('chat-scroll-to-bottom');
  await expect(scrollBtn).toBeDisabled();

  // A layout correction may disable the button between the check and the click.
  await expect(async () => {
    await scrollViewportToTop(page);
    await expect(scrollBtn).toBeEnabled({ timeout: 2_000 });
    await scrollBtn.click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000, intervals: [250, 500, 1_000] });
  await expect(scrollBtn).toBeDisabled({ timeout: 5_000 });
  await expect
    .poll(async () =>
      page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    )
    .toBeLessThan(4);
}

async function checkFind(page: Page) {
  // The counted match, the newest one, is cut off behind Read more, so the first Enter shows it.
  await scrollViewportToTop(page);
  await page.keyboard.press('ControlOrMeta+f');

  const findBar = page.getByTestId('find-bar');
  await expect(findBar).toBeVisible({ timeout: 5_000 });
  const input = page.getByTestId('thread-find-input');
  await expect(input).toBeFocused();

  await input.fill('deliberately');
  await expect(findBar).toContainText('12 of 12', { timeout: 3_000 });

  const results = page.getByTestId('chat-find-results');
  await expect(results.locator('button[aria-current=true]')).toContainText('deliberately');
  await input.press('Enter');
  await expect(results).toBeHidden();
  await expect.poll(() => page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(findBar).toContainText('12 of 12');

  await input.press('Enter');
  // Exact, since "11 of 12" contains "1 of 12".
  await expect(findBar.getByText('1 of 12', { exact: true })).toBeVisible();

  await input.press('Shift+Enter');
  await expect(findBar).toContainText('12 of 12');

  await input.press('Escape');
  await expect(findBar).toBeHidden();
}

async function checkWrapping(page: Page) {
  expect(OVERFLOW_TEXT.length).toBeLessThan(600);

  await sendMessage(page, OVERFLOW_TEXT);
  // A send can finish before the new bubble mounts.
  const bubble = page.getByTestId('chat-user-bubble').filter({ hasText: UNBREAKABLE });
  await expect(bubble).toBeVisible({ timeout: 10_000 });
  await expect(bubble).toContainText(UNBREAKABLE);

  const box = await bubble.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    width: el.getBoundingClientRect().width,
    clamped: el.querySelector('[data-clamp]') !== null,
    column: el.closest('[data-testid="chat-transcript"]')!.getBoundingClientRect().width,
    // How far the messages reach past the text, to the message box's edge.
    outset: parseFloat(getComputedStyle(el).getPropertyValue('--mf-tr-outset')),
  }));
  expect(box.clamped).toBe(false);
  expect(box.width).toBeLessThanOrEqual((box.column + box.outset) * 0.85 + 1);
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);

  await waitForIdle(page, 60_000);
}

async function checkLinkOrder(page: Page) {
  const bubble = page.getByTestId('chat-user-bubble').filter({ hasText: UNBREAKABLE });
  const copy = page.getByTestId('chat-link-copy-url');
  const link = (url: string) => bubble.locator(`[data-testid="chat-link"][href="${url}"]`);

  // Radix opens a tooltip on focus only when the last input came from the keyboard.
  await page.keyboard.press('Shift');
  await link(LINKS[0]!).focus();
  for (const url of LINKS) {
    await expect(link(url)).toBeFocused();
    await expect(copy).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(copy).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(copy).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await page.keyboard.press('Tab');
  }
  await expect(copy).toHaveCount(0);
  const onward = await bubble.evaluate((el) => {
    const active = document.activeElement!;
    const follows = el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING;
    return active !== document.body && !el.contains(active) && Boolean(follows);
  });
  expect(onward).toBe(true);

  await link(LINKS[1]!).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(link(LINKS[0]!)).toBeFocused();
}
