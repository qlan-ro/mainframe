import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { openRow, openWork } from '../../../../../packages/e2e/helpers/tauri/transcript.js';
import {
  createCaptureChat,
  parkPointer,
  renameChat,
  setText,
  seedWorkbench,
  stubUsage,
  WORKSPACE_FILES,
} from '../../seed.mts';
import { talkedSession } from './workspace-seed.mts';
import { settled } from '../../settled.mts';
import type { CaptureArea, CaptureContext } from '../../types.mts';

async function hoverAction(page: CaptureContext['page'], prefix: string) {
  const button = page.locator(`[data-testid^="${prefix}"]:not([data-testid^="${prefix}full-"])`);
  await page.locator('[data-transcript-row-line]').filter({ has: button }).hover();
  await button.waitFor();
  return button;
}

export const groups: CaptureArea['groups'] = [
  {
    board: 'Chat-SideChat',
    launch: { recordingKey: 'messaging' },
    before: stubUsage,
    seed: async (ctx) => {
      await talkedSession(ctx, 'What is 2 + 2? Reply with just the number.', 'Where is greeting defined?');
    },
    states: [
      {
        id: 'side-chat-tab',
        caption:
          '**Side chat, in its tab.** The header’s side-chat button opens it, and takes the tab away again while it is in front.',
        setup: async ({ page, vars }) => {
          await page.getByTestId(`side-chat-toggle-${vars['chat']}`).click();
          await page.locator('[data-testid^="workspace-actions-chat-"]').waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
      { id: 'side-chat-dark', caption: '**Dark.**', crop: [860, 0, 580, 900], theme: 'dark' },
      {
        id: 'side-chat-hidden',
        caption:
          '**Tab closed.** The side chat, and a message typed but not sent, are kept. The button opens it again.',
        crop: [317, 0, 1123, 180],
        setup: async ({ page, vars }) => {
          await page.getByTestId(`side-chat-toggle-${vars['chat']}`).click();
          await page.getByTestId('workspace-surface').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
        wait: 900,
      },
      {
        id: 'side-chat-undo',
        caption: '**Discarded.** Nothing is asked. Undo brings the side chat back for ten seconds, then it is deleted.',
        crop: [317, 0, 1123, 180],
        setup: async ({ page, vars }) => {
          await page.getByTestId(`side-chat-toggle-${vars['chat']}`).click();
          await page.locator('[data-testid^="workspace-actions-chat-"]').click();
          await page.locator('[data-testid^="side-chat-discard-"]').click();
          await page.getByRole('button', { name: 'Undo', exact: true }).waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
  {
    board: 'Workspace-Chats',
    launch: { recordingKey: 'messaging', mockFork: true },
    before: stubUsage,
    seed: async (ctx) => {
      await talkedSession(ctx, 'What is 2 + 2? Reply with just the number.', 'Where is greeting defined?');
    },
    states: [
      {
        id: 'fork-tab',
        caption:
          '**A fork, beside its parent.** “Fork from here” opens it as a tab. The parent stays the conversation, and the session column leaves its room (W6).',
        setup: async ({ page }) => {
          await page.getByTestId('chat-assistant-message').first().hover();
          await page.getByTestId('chat-assistant-message-fork').first().click();
          await page
            .locator('[data-testid^="workspace-conversation-chat-"] [data-testid="chat-user-message"]')
            .first()
            .waitFor({ timeout: 15_000 });
          await parkPointer(page);
        },
        wait: 900,
      },
      {
        id: 'fork-tab-dark',
        caption: '**Dark.**',
        theme: 'dark',
      },
      {
        id: 'session-menu',
        caption: '**Any session can open here**: ⌘-click, ⌘⇧\\, or this menu.',
        crop: [0, 48, 720, 660],
        setup: async ({ page, vars }) => {
          await page
            .locator(`[data-testid="sessions-row"][data-chat-id="${vars['other']}"]`)
            .click({ button: 'right' });
          await page.getByTestId('sessions-ctx-open-workspace').waitFor();
        },
      },
      {
        id: 'session-tab',
        caption:
          '**Two chats in the workspace.** A fork and a session, each with its glyph. The sidebar tints the one that shows.',
        setup: async ({ page }) => {
          await page.getByTestId('sessions-ctx-open-workspace').click();
          await page.locator('[data-testid^="workspace-tab-chat-"]').nth(1).waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
  {
    board: 'Workspace-Chats',
    launch: { recordingKey: 'messaging', mockFork: true },
    viewport: { width: 1180, height: 800 },
    before: stubUsage,
    seed: async (ctx) => {
      await talkedSession(ctx, 'What is 2 + 2? Reply with just the number.', 'Where is greeting defined?');
    },
    states: [
      {
        id: 'fork-1180',
        caption: '**1180 px.** Half the area right of the sidebar, never under 320 px; the chat keeps 360 (W4).',
        setup: async ({ page }) => {
          await page.getByTestId('chat-assistant-message').first().hover();
          await page.getByTestId('chat-assistant-message-fork').first().click();
          await page
            .locator('[data-testid^="workspace-conversation-chat-"] [data-testid="chat-user-message"]')
            .first()
            .waitFor({ timeout: 15_000 });
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
  {
    board: 'Workspace-Agent',
    launch: { recordingKey: 'task-subagent' },
    before: stubUsage,
    seed: async (ctx) => {
      const { page } = ctx;
      await talkedSession(ctx, 'Delegate finding the greeting export to a subagent', 'Find the greeting export');
      await sendMessage(page, 'Thanks — what did it find?');
      await waitForIdle(page, 60_000);
      await renameChat(page, ctx.vars['chat']!, 'Find the greeting export');
    },
    states: [
      {
        id: 'subagent-hover',
        caption: 'Point at the agent’s row to open its work beside the chat.',
        setup: async ({ page }) => {
          await openWork(page, 0);
          await settled(page);
          await hoverAction(page, 'chat-task-open-');
        },
      },
      {
        id: 'subagent-done',
        caption: '**A sub-agent.** From “Open in workspace” on its row, or from the Activity section. Read-only.',
        setup: async ({ page }) => {
          await page.locator('[data-testid^="chat-task-open-"]').click();
          await page.locator('[data-testid^="workspace-agent-result-"]').waitFor({ timeout: 15_000 });
          await setText(
            page.locator('[data-testid^="workspace-agent-status-"][data-status="completed"]'),
            'done in 1 s',
          );
          await parkPointer(page);
        },
        wait: 900,
      },
      { id: 'subagent-dark', caption: '**Dark.**', crop: [860, 0, 580, 640], theme: 'dark' },
    ],
  },
  {
    board: 'Workspace-Chats',
    launch: { recordingKey: 'mcp-delegate-stop' },
    before: stubUsage,
    seed: async (ctx) => {
      const { page } = ctx;
      const { atlas } = await seedWorkbench(page, WORKSPACE_FILES);
      const id = await createCaptureChat(page, atlas, 'task-running', 'acceptEdits');
      await sendMessage(page, 'Delegate a long task, I will stop you after');
      await page.getByText('Delegated; it is running now.').waitFor({ timeout: 60_000 });
      await waitForIdle(page, 60_000);
      await renameChat(page, id, 'Race review of the diff');
    },
    states: [
      {
        id: 'task-running',
        caption:
          '**A delegated task, running.** The line at the bottom names its provider and has Stop, which acts at once (K4).',
        setup: async ({ page }) => {
          await openWork(page, 0);
          await (await hoverAction(page, 'chat-tool-delegate-task-open-')).click();
          await page.locator('[data-testid^="workspace-chat-stop-"]').waitFor({ timeout: 15_000 });
          await parkPointer(page);
        },
        wait: 900,
      },
      {
        id: 'task-stopped',
        caption: '**Stopped.** The status says so and Stop goes.',
        crop: [860, 0, 580, 320],
        setup: async ({ page }) => {
          await page.locator('[data-testid^="workspace-chat-stop-"]').click();
          await page
            .locator('[data-testid^="workspace-chat-status-"][data-status="stopped"]')
            .waitFor({ timeout: 15_000 });
          const ran = page.locator('[data-status="stopped"]', { hasText: /^stopped · [\d.]+s$/ });
          await setText(ran, 'stopped · 0.5s');
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
  {
    board: 'Workspace-Chats',
    launch: { recordingKey: 'mcp-delegate' },
    before: async (page) => {
      await stubUsage(page);
      await page.addInitScript(() =>
        localStorage.setItem('mf:ui-prefs', JSON.stringify({ state: { finishedWork: 'open' }, version: 10 })),
      );
    },
    seed: async (ctx) => {
      const { page } = ctx;
      const { atlas } = await seedWorkbench(page, WORKSPACE_FILES);
      const id = await createCaptureChat(page, atlas, 'task-done', 'acceptEdits');
      await sendMessage(page, 'Delegate a race review of the diff to a child chat');
      await page.getByText('The child chat found no data races in the diff.').waitFor({ timeout: 60_000 });
      await waitForIdle(page, 60_000);
      await renameChat(page, id, 'Race review of the diff');
    },
    states: [
      {
        id: 'task-done',
        caption: '**A delegated task, done.** Open the child chat beside the completed step in the parent.',
        setup: async ({ page }) => {
          await openWork(page, 0);
          const card = page.getByTestId('chat-tool-delegate-task-card');
          await openRow(card);
          await card.getByTestId('chat-agent-result').filter({ hasText: 'No data races found' }).waitFor();
          await (await hoverAction(page, 'chat-tool-delegate-task-open-')).click();
          const child = page.locator('[data-testid^="workspace-conversation-chat-"]');
          await child.getByText('No data races found: every shared write is behind the session mutex.').waitFor();
          await setText(
            page.locator('[data-testid^="workspace-chat-status-"][data-status="completed"]'),
            'done in 1 s',
          );
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
];
