/**
 * §transcript-work — a turn's record end to end: the "Finished work" setting,
 * a permission request on the plain list (its progress indicator says the turn
 * waits; the turn has no record until it ends), and how a turn ended.
 *
 * Recordings: `messaging` (a Bash turn), `permissions-interactive` (a Write that
 * is asked for twice) and `turn-finished` (a Bash turn its provider completed).
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitConnected, waitForIdle } from '../helpers/tauri/wait.js';
import { waitForDialogScrimsGone } from '../helpers/tauri/menus.js';
import { openRow, toolRow, workRows } from '../helpers/tauri/transcript.js';
import { openChats, openView } from '../helpers/tauri/navigation.js';

function recordedChat(recordingKey: string, permissionMode: 'default' | 'acceptEdits' = 'acceptEdits') {
  let app: TauriAppFixture;
  let project: TauriProject;
  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, permissionMode);
  });
  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });
  return () => app.page;
}

const choice = (page: Page, id: 'fold' | 'open') =>
  page.getByTestId(`settings-chat-steps-${id === 'open' ? 'always' : 'click'}`);

async function openChatSettings(page: Page) {
  await waitForDialogScrimsGone(page);
  await openView(page, 'settings');
  await expect(page.getByTestId('settings-surface')).toBeVisible();
  await page.getByTestId('settings-nav-chat').click();
}

/** Turns the plain transcript list on: its running turn says what it does in one progress indicator. */
async function usePlainList(page: Page) {
  await openChatSettings(page);
  const plain = page.getByTestId('settings-chat-scroller');
  if (await plain.isChecked()) await plain.click();
  await expect(plain).toHaveAttribute('aria-checked', 'false');
  await openChats(page);
  await waitForDialogScrimsGone(page);
}

/** The plain list's progress indicator under the running turn (`TurnProgress`). */
const progressText = (page: Page) => page.getByTestId('chat-turn-progress-text');

async function chooseFinishedWork(page: Page, id: 'fold' | 'open') {
  await openChatSettings(page);
  await page.getByTestId('settings-chat-steps-group').click();
  await choice(page, id).click();
  await openChats(page);
  await waitForDialogScrimsGone(page);
}

test.describe('§transcript-work — finished work', () => {
  const pageFor = recordedChat('messaging');

  test('folds by default, keeps an opened row over a change of the setting, and persists', async () => {
    const page = pageFor();
    await openChatSettings(page);
    await expect(page.getByTestId('settings-chat-steps-group')).toHaveText('On click');
    await openChats(page);

    await sendMessage(page, 'What is 2 + 2? Reply with just the number.');
    await waitForIdle(page, 60_000);
    await sendMessage(page, 'List the files in this project using bash ls.');
    await waitForIdle(page, 60_000);
    const work = workRows(page).last();
    await expect(work).toHaveAttribute('aria-expanded', 'false');
    await expect(toolRow(page, 'Bash')).toBeHidden();

    await chooseFinishedWork(page, 'open');
    await expect(work).toHaveAttribute('aria-expanded', 'true');
    const row = toolRow(page, 'Bash').first();
    await openRow(row);
    await expect(row.getByTestId('chat-bash-output')).toContainText('CLAUDE.md');

    await chooseFinishedWork(page, 'fold');
    await expect(row.getByTestId('chat-bash-output')).toContainText('CLAUDE.md');

    await chooseFinishedWork(page, 'open');
    await page.reload();
    await openChatSettings(page);
    await expect(page.getByTestId('settings-chat-steps-group')).toHaveText('Always');
  });
});

test.describe('§transcript-work — permission requests', () => {
  const pageFor = recordedChat('permissions-interactive', 'default');

  test('a turn that waits says so, has no record until it ends, and its request can be answered', async () => {
    const page = pageFor();
    await usePlainList(page);
    await sendMessage(page, 'Create a file at /tmp/mf-e2e-test.txt with content "hello"');
    await expect(page.getByTestId('chat-permission-gate')).toBeVisible({ timeout: 45_000 });
    await expect(progressText(page)).toHaveText('Waiting on you');
    await expect(workRows(page)).toHaveCount(0);
    // The step that waits is a plain running line (T1k); the question is the gate's card.
    await expect(toolRow(page, 'Write').last()).toContainText('Writing');
    await page.getByTestId('chat-permission-option-reject-once').click();
    await waitForIdle(page, 60_000);
    await expect(workRows(page)).toHaveCount(1);

    await sendMessage(page, 'Create /tmp/mf-e2e-test.txt again');
    await expect(page.getByTestId('chat-permission-gate')).toBeVisible({ timeout: 45_000 });
    await expect(progressText(page)).toHaveText('Waiting on you');
    await expect(workRows(page)).toHaveCount(1);
    await page.getByTestId('chat-permission-option-allow-once').click();
    await waitForIdle(page, 60_000);
    await expect(page.getByTestId('chat-permission-gate')).toHaveCount(0);
    // This recording says nothing of how its turns end, so neither does the record.
    await expect(workRows(page).last()).toHaveAccessibleName(/^Worked/);
  });
});

test.describe('§transcript-work — how a turn ended', () => {
  const pageFor = recordedChat('turn-finished');

  test('a turn whose provider says it completed reads Finished, also after a reload', async () => {
    const page = pageFor();
    await sendMessage(page, 'List the files');
    await waitForIdle(page, 60_000);
    await expect(workRows(page).last()).toHaveAccessibleName(/^Finished: Worked/);
    await page.reload();
    await waitConnected(page);
    await expect(workRows(page).last()).toHaveAccessibleName(/^Finished: Worked/, { timeout: 15_000 });
  });
});
