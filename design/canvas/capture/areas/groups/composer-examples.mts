import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { WORK_DIR } from '../../isolation.mts';
import { openSession, parkPointer, reload } from '../../seed.mts';
import type { CaptureGroup } from '../../types.mts';
import { before, seed, turn } from './composer-fixtures.mts';
import { patch, type Json } from './session-panel-seed.mts';

export const examples: CaptureGroup[] = [
  {
    board: 'Chat-ComposerFlow',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      const { page, vars } = ctx;
      execFileSync('git', ['branch', 'fix-reset'], { cwd: path.join(WORK_DIR, 'projects', 'atlas-web') });
      await patch(page, /\/api\/chats(\?.*)?$/, (chats: Json[]) => {
        const parent = chats.find((chat) => chat['id'] === vars['chat']);
        if (!parent) return chats;
        return [
          ...chats,
          ...['Check the weekly reset', 'Review the tests'].map((title, index) => ({
            ...parent,
            title,
            id: `helper-${index}`,
            parentChatId: vars['chat'],
            delegation: { taskId: `review-${index}`, role: 'review', status: 'running' },
          })),
        ];
      });
      await reload(page);
      await openSession(page, vars['chat']!);
      await turn(page, 'Where does the quota reset?');
      await turn(page, 'Read the tests around it');
      await turn(page, 'Write the missing test');
      await sendMessage(page, 'Fix the reset');
      await page.getByTestId('chat-composer-cancel').waitFor();
      await parkPointer(page);
    },
    states: [
      { id: 'stop-all', caption: '**Stop all** counts the turn and both agents.', wait: 1200 },
      {
        id: 'busy-folder',
        caption: '**Another session is working here.** Start in a new worktree.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('sidebar-action-new-thread').click();
          await page.getByTestId('welcome-project').click();
          await page.getByTestId(`welcome-project-${vars['project']}`).click();
          await page.getByTestId('composer-busy-worktree').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'folder-question',
        caption: '**Switch branches** only after confirming the change.',
        setup: async ({ page }) => {
          await page.getByTestId('composer-branch-picker').click();
          await page.getByTestId('composer-branch-option-fix-reset').click();
          await page.getByTestId('git-confirm-dialog').getByText('Switch to fix-reset?').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-ComposerFlow',
    viewport: { width: 390, height: 720 },
    launch: { recordingKey: 'composer-running' },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await ctx.page.getByTestId('hide-sidebar-button').click();
      await parkPointer(ctx.page);
    },
    states: [{ id: 'narrow-window', caption: '**Narrow window.** Model and permissions share one menu.', wait: 800 }],
  },
];
