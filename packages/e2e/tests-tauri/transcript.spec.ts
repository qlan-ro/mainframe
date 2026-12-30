import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';

test.describe.configure({ mode: 'serial' });

// ─── §11 Transcript — fenced code block (reused `chat-status` recording) ──────

test.describe('§transcript — code block', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'chat-status' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('fenced code block renders a language label and a working copy button', async () => {
    const { page } = app;
    await sendMessage(page, 'Explain what TypeScript generics are in two sentences.');
    await waitForIdle(page, 60_000);
    // Second recorded reply contains three ```typescript fences.
    await sendMessage(
      page,
      'Now explain TypeScript mapped types, conditional types, and template literal types. Be thorough.',
    );
    await waitForIdle(page, 90_000);

    const codeCopy = page.getByTestId('chat-code-copy').first();
    await codeCopy.waitFor({ timeout: 10_000 });
    await expect(page.getByText('typescript', { exact: true }).first()).toBeVisible();

    // Code Block's icon button: its name says Copy, then Copied.
    await expect(codeCopy).toHaveAccessibleName('Copy');
    await codeCopy.click();
    await expect(codeCopy).toHaveAccessibleName('Copied', { timeout: 3_000 });

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain('type Readonly<T>');
  });
});

// ─── §11 Transcript — compaction pill (compaction) ─────────────────────────────

test.describe('§transcript — compaction pill', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'compaction' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('system message renders the compaction pill after a compaction event', async () => {
    const { page } = app;
    await sendMessage(page, 'Summarize our conversation so far and keep going');

    // The recording's onCompactStart/onCompact fire before the next assistant reply — the
    // resulting bare {type:'compaction'} system message sets isCompacted, so CompactionPill
    // renders instead of the plain-text SystemTextPill branch.
    const pill = page.getByTestId('chat-compaction-pill').first();
    await pill.waitFor({ timeout: 45_000 });
    await expect(pill).toContainText('Context compacted');

    await waitForIdle(page, 60_000);
  });
});

// ─── §11 Transcript — scroll position across a session switch ─────────────────

async function createSession(app: TauriAppFixture, project: TauriProject, name: string) {
  const id = await createTauriChat(app.page, project.projectId, 'default');
  for (let turn = 0; turn < 3; turn++) {
    await sendMessage(
      app.page,
      `Session ${name}, turn ${turn}. ${'Filler sentence to build transcript height. '.repeat(12)}`,
    );
    await waitForIdle(app.page);
  }
  return id;
}

test.describe('§transcript — scroll on session switch', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatA: string;
  let chatB: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);
    chatA = await createSession(app, project, 'A');
    chatB = await createSession(app, project, 'B');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('switching sessions lands at the tail, even after reading back in the previous one', async () => {
    const { page } = app;
    const viewport = page.getByTestId('chat-thread-viewport');
    const gapToTail = () => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
    const openAtTail = async (id: string) => {
      await sessionsSidebar(page).open(id);
      await expect(viewport).toHaveAttribute('data-mf-chat-id', id);
      const list = viewport.getByTestId('chat-message-list');
      await expect(list).toHaveAttribute('data-loaded-user-count', '3', { timeout: 10_000 });
      await expect(list).not.toHaveAttribute('data-rows-pending');
      await expect
        .poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 10_000 })
        .toBeGreaterThan(200);
      await expect.poll(gapToTail, { timeout: 10_000 }).toBeLessThan(4);
    };

    await openAtTail(chatA);
    // A scrollTop write during layout can look like browser anchoring. Wheel input releases follow.
    await viewport.hover();
    await page.mouse.wheel(0, -1000);
    await expect.poll(gapToTail, { timeout: 5_000 }).toBeGreaterThan(100);

    await openAtTail(chatB);
    await openAtTail(chatA);
  });
});
