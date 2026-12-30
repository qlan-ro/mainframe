import { LIVE_TASKS } from './session-panel-fixtures.mts';
import { expandActivity } from '../../../../../packages/e2e/helpers/tauri/activity.js';
import { fail, parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import { stubSession, seedSession, PLAN_TURN, SCHEDULE_TURN } from './session-panel-seed.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
  {
    board: 'Chat-SessionPanel-Modes',
    launch: { recordingKey: 'todo-write' },
    before: (page) => stubSession(page, { tasks: LIVE_TASKS }),
    seed: (ctx) => seedSession(ctx, PLAN_TURN),
    states: [
      { id: 'docked', caption: '**Beside the chat.** The window has room for both.' },
      {
        id: 'hidden',
        caption: '**Closed.** The button at the top right opens it again, or ⌘I.',
        setup: async ({ page }) => {
          await page.getByTestId('right-column-toggle').click();
          await page.getByTestId('right-column').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-Modes',
    viewport: { width: 1000, height: 900 },
    launch: { recordingKey: 'todo-write' },
    before: (page) => stubSession(page, { tasks: LIVE_TASKS }),
    seed: async (ctx) => {
      await ctx.page.setViewportSize({ width: 1440, height: 900 });
      await seedSession(ctx, PLAN_TURN);
      await ctx.page.setViewportSize({ width: 1000, height: 900 });
      await ctx.page.getByTestId('right-column').waitFor({ state: 'detached' });
    },
    states: [
      {
        id: 'floating',
        caption:
          '**No room beside the chat.** The button slides it over the chat. Esc, or a press outside, takes it away again.',
        setup: async ({ page }) => {
          await page.getByTestId('right-column-toggle').click();
          await page.getByTestId('right-column').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-ActivityWindow',
    launch: { recordingKey: 'schedule-pills' },
    before: (page) => stubSession(page, { tasks: LIVE_TASKS, children: true }),
    seed: (ctx) => seedSession(ctx, SCHEDULE_TURN),
    states: [
      {
        id: 'jump',
        caption:
          '**A schedule row was clicked.** Its marker is scrolled into view and highlighted for about two seconds.',
        setup: async ({ page }) => {
          await expandActivity(page);
          await page.getByTestId('session-panel-activity-schedule:toolu_sched_1').click();
          await page.locator('[data-activity-flash]').waitFor();
        },
        wait: 400,
      },
    ],
  },
  {
    board: 'Workspace-SessionPanel',
    launch: { recordingKey: 'todo-write' },
    before: (page) => stubSession(page, { tasks: LIVE_TASKS }),
    seed: (ctx) => seedSession(ctx, PLAN_TURN),
    states: [
      {
        id: 'parked',
        caption:
          '**Workspace open.** The panel leaves its room to the open files (W6). Running work shows above the message box instead.',
        setup: async ({ page }) => {
          await page.keyboard.press('Meta+Shift+W');
          await page.getByTestId('workspace-surface').waitFor();
          await page.getByTestId('right-column').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
      },
      {
        id: 'floating',
        caption: '**The button slides it over the workspace.** Session and Files are its two sides.',
        setup: async ({ page }) => {
          await page.getByTestId('right-column-toggle').click();
          await page.getByTestId('right-column').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-ActivityError',
    before: async (page) => {
      await stubUsage(page);
      await fail(page, /\/api\/chats\/[^/]+\/background-tasks$/, 'the daemon did not answer');
    },
    seed: async ({ page }) => {
      await seedWorkbench(page);
      await page.getByText('Couldn’t load all activity').waitFor();
    },
    states: [
      {
        id: 'activity-load-error',
        caption: '**Earlier tasks did not load.** The section says why and keeps its other rows.',
        crop: [1140, 0, 300, 560],
      },
    ],
  },
];
