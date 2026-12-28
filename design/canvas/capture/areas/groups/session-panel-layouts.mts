import { LIVE_TASKS } from './session-panel-fixtures.mts';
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
      { id: 'docked', caption: '**Docked.** The chat column has room for both.' },
      {
        id: 'hidden',
        caption: '**Closed.** The toggle in the session header opens it again.',
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-toggle').click();
          await page.getByTestId('session-panel-root').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-Modes',
    viewport: { width: 1180, height: 900 },
    launch: { recordingKey: 'todo-write' },
    before: (page) => stubSession(page, { tasks: LIVE_TASKS }),
    seed: async (ctx) => {
      await ctx.page.setViewportSize({ width: 1440, height: 900 });
      await seedSession(ctx, PLAN_TURN);
      await ctx.page.setViewportSize({ width: 1180, height: 900 });
      await ctx.page.getByTestId('session-panel-root').waitFor({ state: 'detached' });
    },
    states: [
      {
        id: 'floating',
        caption:
          '**Floating on a narrow column.** It ends 8 px above the composer, which stays usable. Esc, or a press outside, parks it again.',
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-toggle').click();
          await page.getByTestId('session-panel-overlay').waitFor();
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
          await page.getByTestId('session-panel-activity-toggle').click();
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
        caption: '**Workspace open.** The narrower chat column parks the panel (W6).',
        setup: async ({ page }) => {
          await page.keyboard.press('Meta+Shift+W');
          await page.getByTestId('workspace-surface').waitFor();
          await page.getByTestId('session-panel-root').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
      },
      {
        id: 'floating',
        caption: '**The toggle floats it over the chat column.**',
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-toggle').click();
          await page.getByTestId('session-panel-overlay').waitFor();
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
        crop: [1124, 48, 316, 560],
      },
    ],
  },
];
