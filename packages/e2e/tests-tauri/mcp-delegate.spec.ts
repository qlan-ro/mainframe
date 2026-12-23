/**
 * §mcp-delegate — an agent delegates a task over the orchestration MCP server
 * (docs/specs/2026-10-06-mcp-orchestration-server.md, test plan "E2E").
 *
 * Runs in E2E_MODE=mock. The parent's recording (`mcp-delegate.0`) carries an
 * `mcp_call` step: the mock CLI makes a real `tools/call delegate_task` to the
 * daemon's `/mcp` endpoint with its spawn credential. The daemon creates the
 * child chat, which replays `mcp-delegate.1`; when the child goes idle the
 * daemon holds its result until the parent is idle, then delivers it as the
 * parent's second turn.
 *
 * The child is a task chat: it has no sidebar row, and lives inside the
 * parent's `delegate_task` card, which expands into its live transcript.
 *
 * The three scenarios below (ceiling refusal, Stop cascade, wait mode) each
 * get their own `describe`, own `launchTauriApp`/recording key, and
 * `retries: 0`: the mock CLI's recordings are picked by a per-key spawn
 * counter that only resets with a fresh app/daemon, so sharing one app
 * across tests (as the three tests above do) means a retry's extra
 * `createTauriChat` call would consume the next recording out of order —
 * `retries: 1` is there for live-AI nondeterminism (playwright.config.ts),
 * which does not apply to deterministic mock replay, so there is nothing to
 * gain from retrying these and a real drift risk from doing so.
 *
 * Testid reference:
 *   chat-tool-delegate-task-card / -toggle / -receipt, -open-<taskId> — the task's row
 *   chat-tool-delegate-task-transcript-<taskId> — the child's steps inside the row
 *   sessions-row (data-chat-id) — a sidebar row; the child never gets one
 *   chat-absorbed-message — the delivered result message, which the row shows instead (T1f)
 *   chat-header-parent-link     — the child's "Delegated by" link
 *   workspace-conversation-chat-<chatId> — the task's chat as a workspace tab
 */

import { test, expect, type Locator } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitConnected, waitForIdle } from '../helpers/tauri/wait.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { delegatedStatuses } from '../helpers/tauri/chats.js';
import { openRow, openWork, workRows } from '../helpers/tauri/transcript.js';
import { daemonFetch } from '../fixtures/daemon.js';

const taskStatus = (card: Locator) => card.getByTestId('chat-tool-delegate-task-card-receipt').locator('[data-status]');

test.describe('§mcp-delegate (mock CLI calls the real /mcp endpoint)', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'mcp-delegate' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'acceptEdits');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('delegate → the child stays out of the sidebar → its result lands in its row', async () => {
    const { page } = app;
    await sendMessage(page, 'Delegate a race review of the diff to a child chat');

    // The result message itself is not drawn: the parent's next turn simply follows.
    await expect(page.getByText('The child chat found no data races in the diff.')).toBeVisible({ timeout: 60_000 });
    await waitForIdle(page, 60_000);
    await expect(page.getByTestId('chat-absorbed-message')).toHaveCount(1);
    await expect(page.locator('[data-testid^="chat-task-result-"]')).toHaveCount(0);

    // Finished child work folds its turn, which still names it.
    await expect(page.getByRole('button', { name: '1 agent: show it' })).toBeVisible();
    await openWork(page, 0);
    const card = page.getByTestId('chat-tool-delegate-task-card');
    await expect(card).toContainText('Race review');
    await expect(taskStatus(card)).toHaveAttribute('data-status', 'success');
    // The child row has loaded (the card reads its status), yet the sidebar lists only the parent.
    await expect(page.getByTestId('sessions-row')).toHaveCount(1);
    await expect(page.getByTestId('sessions-row-fork-nest')).toHaveCount(0);
  });

  test("the row opens on the child's steps and its result", async () => {
    const { page } = app;
    const card = page.getByTestId('chat-tool-delegate-task-card');
    await openRow(card);
    await expect(card.getByTestId('chat-agent-result')).toContainText('No data races found', { timeout: 15_000 });
    const transcript = card.locator('[data-testid^="chat-tool-delegate-task-transcript-"]');
    await expect(transcript).toContainText('No data races found', { timeout: 15_000 });
  });

  test('the row opens the child as an agent tab in the workspace, beside the parent', async () => {
    const { page } = app;
    const card = page.getByTestId('chat-tool-delegate-task-card');
    await expect(card).toBeVisible();

    await page.locator('[data-testid^="chat-tool-delegate-task-open-"]').click();

    // Beside the parent, not instead of it: the parent's row is still in the
    // chat column, and the task's whole transcript is in its tab.
    const tab = page.locator('[data-testid^="workspace-conversation-chat-"]');
    await expect(tab).toContainText('Review the diff for data races', { timeout: 15_000 });
    await expect(page.locator('[data-surface="chat"]').getByTestId('chat-tool-delegate-task-card')).toBeVisible();

    const header = tab.locator('[data-testid^="workspace-chat-header-"]');
    await expect(header).toContainText('Delegated task');
    await expect(header.locator('[data-testid^="workspace-chat-stop-"]')).toHaveCount(0);
    await expect(page.getByTestId('sessions-row')).toHaveCount(1);
  });

  test("its tab ends on the task's answer", async () => {
    // TODO(bug): a finished task's tab draws its steps without the answer (UnlistedTask in ChatTabBody.tsx).
    test.fail();
    const tab = app.page.locator('[data-testid^="workspace-conversation-chat-"]');
    await expect(tab).toContainText('No data races found');
  });

  test('its tab says that the task completed', async () => {
    // TODO(bug): the list leaves finished tasks out, and the tab of one that is not listed has no status (UnlistedTask in ChatTabBody.tsx).
    test.fail();
    const header = app.page.locator('[data-testid^="workspace-chat-header-"]');
    await expect(header.locator('[data-testid^="workspace-chat-status-"]')).toHaveAttribute('data-status', 'completed');
  });

  test('moved to the chat column, the child links back to its delegator', async () => {
    const { page } = app;
    await page.locator('[data-testid^="workspace-chat-promote-"]').click();
    const parentLink = page.getByTestId('chat-header').getByTestId('chat-header-parent-link');
    await expect(parentLink).toContainText('Delegated by', { timeout: 15_000 });
    await parentLink.click();
    await expect(page.getByTestId('chat-tool-delegate-task-card')).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('§mcp-delegate requests surface in the parent', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'delegate-gate', mockMaxDelayMs: 2_500 });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'acceptEdits');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('two tasks ask: one request shows above the composer at a time, oldest first', async () => {
    const { page } = app;
    await sendMessage(page, 'Have another agent check the migration');
    const gate = page.getByTestId('chat-thread-gate-slot');
    await expect(gate).toContainText('1 more waiting', { timeout: 60_000 });
    await expect(gate).toContainText('Check the migration');
    await expect(page.getByTestId('chat-permission-rule')).toHaveText('Bash(cargo test *)');
    // The strip steps back, and the item being answered is left out of it.
    await expect(page.getByTestId('composer-activity-summary')).toContainText('1 more needs you');

    await gate.getByTestId('chat-permission-option-allow-once').click();
    await expect(gate).toContainText('Review the diff', { timeout: 15_000 });
    await expect(gate).not.toContainText('more waiting');
    await gate.getByTestId('chat-permission-option-allow-once').click();
    await expect(gate).toHaveCount(0, { timeout: 15_000 });
  });
});

// Each scenario below owns its app/recording key end to end (see the file
// doc comment) and disables retries: a failure here is deterministic.
test.describe('§mcp-delegate privilege-ceiling refusal', () => {
  test.describe.configure({ retries: 0 });
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'mcp-delegate-ceiling' });
    project = await createTauriProject(app.page);
    // `default`: the caller prompts before every edit, well under `yolo`.
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test("a delegate_task call above the caller's privilege mode is refused, not created", async () => {
    const { page } = app;
    await sendMessage(page, 'Try to delegate with a higher permission mode than I have');
    await waitForIdle(page, 60_000);

    // A refused call has no child to show: its row opens, by itself, on the refusal.
    await openWork(page);
    const card = page.getByTestId('chat-tool-delegate-task-card');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(taskStatus(card)).toHaveAttribute('data-status', 'failed');
    await expect(card.getByTestId('chat-agent-result')).toContainText('permission_mode_escalation_denied', {
      timeout: 15_000,
    });

    // The ceiling refuses the call before any child chat is created: the
    // sidebar still lists only the caller.
    await expect(page.getByTestId('sessions-row')).toHaveCount(1);
  });
});

test.describe('§mcp-delegate Stop cascade', () => {
  test.describe.configure({ retries: 0 });
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'mcp-delegate-stop' });
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId, 'acceptEdits');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('stopping the parent cancels its delegated task (the real Stop cascade)', async () => {
    const { page } = app;
    await sendMessage(page, 'Delegate a long task, I will stop you after');

    const card = page.getByTestId('chat-tool-delegate-task-card');
    // The turn that delegated it ends at once and folds, over a task that goes on.
    await openWork(page);
    await expect(card).toBeVisible();
    const status = taskStatus(card);
    // The child's recording never completes its turn, so the task stays
    // non-terminal until the Stop below reaches it.
    await expect(status).toHaveAttribute('data-status', 'running', { timeout: 60_000 });

    // The same endpoint the UI's own Stop button calls
    // (`routes/chat_commands.rs::interrupt` → `ChatManager::interrupt_chat`),
    // not `FakePort`: this exercises the real `OrchestrationHooks::
    // on_chat_stopping` → `cascade_stop` path end to end.
    const res = await daemonFetch(`/api/chats/${chatId}/interrupt`, { method: 'POST' });
    expect(res.ok).toBe(true);

    await expect.poll(() => delegatedStatuses(chatId), { timeout: 15_000 }).toEqual(['cancelled']);
    // TODO(bug): 'no result' once the session list was loaded again since, which the next test pins (chats/recent.sql).
    await expect(status).toHaveAttribute('data-status', /^(stopped|unknown)$/, { timeout: 15_000 });
  });

  test('the stopped task still says so once the session list is loaded again', async () => {
    // TODO(bug): the list leaves finished tasks out, and a stopped one then reads as 'no result' (chats/recent.sql).
    test.fail();
    const { page } = app;
    await page.reload();
    await waitConnected(page);
    await sessionsSidebar(page).row(chatId).click();
    await openWork(page);
    await expect(taskStatus(page.getByTestId('chat-tool-delegate-task-card'))).toHaveAttribute(
      'data-status',
      'stopped',
    );
  });
});

test.describe('§mcp-delegate wait mode', () => {
  test.describe.configure({ retries: 0 });
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'mcp-delegate-wait' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'acceptEdits');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('delegate_task mode "wait" returns the result in the same tool call, no second turn', async () => {
    const { page } = app;
    await sendMessage(page, 'Delegate and wait for the result in this same turn');

    // Unlike async mode (the first describe above), this needs no
    // follow-up sendMessage: the daemon capped the wait at
    // policy::MAX_SINGLE_WAIT_MS (well under the child's own quick
    // completion) and returned the terminal result as this very tool
    // call's answer, inside the parent's first and only turn.
    await workRows(page).last().waitFor({ timeout: 60_000 });
    await waitForIdle(page, 60_000);
    // The turn is over once its model stopped, so its record folds at once, whatever the child does.
    await openWork(page);
    const card = page.getByTestId('chat-tool-delegate-task-card');
    await expect(taskStatus(card)).toHaveAttribute('data-status', 'success', { timeout: 15_000 });
    await expect(page.getByTestId('sessions-row')).toHaveCount(1);
  });
});
