import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { openRow, openWork } from '../../../../../packages/e2e/helpers/tauri/transcript.js';
import {
  createCaptureChat,
  openTab,
  parkPointer,
  renameChat,
  seedWorkbench,
  stubUsage,
  WORKSPACE_FILES,
} from '../../seed.mts';
import { talkedSession } from './workspace-seed.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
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
          '**A fork, beside its parent.** “Fork from here” opens it as a tab; the parent stays the conversation and the session panel parks (W6). The header moves it to the chat column, or opens its side chat.',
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
        caption: '**Any session can open here**: ⌘-click, a drag, ⌘⇧\\, or this menu.',
        crop: [300, 0, 720, 420],
        setup: async ({ page, vars }) => {
          await openTab(page, vars['other']!);
          await openTab(page, vars['chat']!);
          await page.getByTestId(`session-tab-${vars['other']}`).click({ button: 'right' });
          await page.getByTestId('session-tab-ctx-open-workspace').waitFor();
        },
      },
      {
        id: 'session-tab',
        caption:
          '**Two chats in the workspace.** A fork and a session, each with its glyph. The sidebar tints the one that shows.',
        setup: async ({ page }) => {
          await page.getByTestId('session-tab-ctx-open-workspace').click();
          await page.locator('[data-testid^="workspace-tab-chat-"]').nth(1).waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
      {
        id: 'drop-target',
        caption: '**Dragging a session tab.** Its drop target is the half of the chat where the workspace opens.',
        crop: [317, 0, 560, 640],
        setup: async ({ page, vars }) => {
          const tab = (await page.getByTestId(`session-tab-${vars['other']}`).boundingBox())!;
          await page.mouse.move(tab.x + 40, tab.y + 12);
          await page.mouse.down();
          await page.mouse.move(tab.x + 60, tab.y + 40, { steps: 4 });
          const target = page.getByTestId('session-drop-workspace');
          await target.waitFor();
          const box = (await target.boundingBox())!;
          await page.mouse.move(box.x + box.width / 2, box.y + 200, { steps: 4 });
        },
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
        id: 'subagent-done',
        caption: '**A sub-agent.** From “Open in workspace” on its row, or from the Activity section. Read-only.',
        setup: async ({ page }) => {
          await openWork(page, 0);
          await page.locator('[data-testid^="chat-task-open-"]').click();
          await page.locator('[data-testid^="workspace-agent-result-"]').waitFor({ timeout: 15_000 });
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
      await page
        .locator('[data-testid="chat-tool-delegate-task-card-receipt"] [data-status="running"]')
        .waitFor({ timeout: 60_000 });
      await renameChat(page, id, 'Race review of the diff');
    },
    states: [
      {
        id: 'task-running',
        caption:
          '**A delegated task, running.** Its robot is filled, its kind line names the provider (T1c), and Stop is immediate (K4).',
        setup: async ({ page }) => {
          await openWork(page, 0);
          await page.locator('[data-testid^="chat-tool-delegate-task-open-"]').click();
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
            .locator('[data-testid^="workspace-chat-status-"][data-status="cancelled"]')
            .waitFor({ timeout: 15_000 });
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
          await card.locator('[data-testid^="chat-tool-delegate-task-open-"]').click();
          const child = page.locator('[data-testid^="workspace-conversation-chat-"]');
          await child.getByText('No data races found: every shared write is behind the session mutex.').waitFor();
          await parkPointer(page);
        },
        wait: 900,
      },
    ],
  },
];
