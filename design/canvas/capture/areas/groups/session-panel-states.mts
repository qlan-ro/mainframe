import { LIVE_TASKS } from './session-panel-fixtures.mts';
import { openSession, parkPointer, reload } from '../../seed.mts';
import {
  PANEL,
  TALL,
  CONTEXT,
  MANY_FILES,
  FILE,
  stubSession,
  seedSession,
  closeWorkspace,
  closeMenu,
  patch,
  PLAN_TURN,
  type Json,
} from './session-panel-seed.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
  {
    board: 'Chat-SessionPanel-States',
    viewport: TALL,
    launch: { recordingKey: 'todo-write' },
    before: (page) => stubSession(page, { tasks: () => LIVE_TASKS().slice(0, 2) }),
    seed: (ctx) => seedSession(ctx, PLAN_TURN),
    states: [
      {
        id: 'docked',
        caption:
          '**Docked.** “Session” and the Sections button, then one section per kind of thing. Hairlines are inset to the text.',
        ...PANEL,
      },
      {
        id: 'sections-menu',
        caption: '**Sections menu.** Each section on or off, remembered for this viewer.',
        crop: [960, 48, 480, 852],
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-sections-menu').click();
          await page.getByTestId('session-panel-sections-menu-tasks').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'sections-off',
        caption: '**Sections turned off.** The card shrinks to what is left.',
        ...PANEL,
        setup: async ({ page }) => {
          for (const key of ['launch', 'memory', 'skills', 'tasks'])
            await page.getByTestId(`session-panel-sections-menu-${key}`).click();
          await closeMenu(page);
        },
      },
      {
        id: 'plan-open',
        caption: '**Plan and files open.** Every step with its state; every file with why it is here.',
        ...PANEL,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-plan-toggle').click();
          await page.getByTestId('session-panel-mentions-all').click();
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-States',
    viewport: TALL,
    before: (page) =>
      stubSession(page, {
        context: { ...CONTEXT, attachments: MANY_FILES.map((name, n) => FILE(n, name)), skillFiles: [] },
      }),
    seed: (ctx) => seedSession(ctx),
    states: [
      {
        id: 'attachments',
        caption: '**Attachments overflow.** One row of tiles ending in “+N”.',
        crop: 'session-panel-section-attachments',
        pad: 12,
      },
      {
        id: 'attachments-all',
        caption: '**Expanded.**',
        crop: 'session-panel-section-attachments',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-attachments-more').click();
          await parkPointer(page);
        },
      },
      {
        id: 'launch-failed',
        caption: '**Launch.** Running ends in Stop, starting spins, a failed run says so and can start again.',
        crop: 'session-panel-card-launch',
        pad: 12,
        setup: async ({ page, vars }) => {
          await page.unroute(/\/launch\/status(\?.*)?$/);
          await patch(page, /\/launch\/status(\?.*)?$/, (data: Json) => ({
            ...data,
            statuses: { daemon: 'running', typecheck: 'starting', 'storybook-design-system-preview': 'failed' },
          }));
          await reload(page);
          await openSession(page, vars['chat']!);
          await closeWorkspace(page);
          await page.getByTestId('session-panel-launch-spinner-typecheck').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'skills-empty',
        caption: '**No skills used.** The section stays, because Manage lives here.',
        crop: 'session-panel-section-skills',
        pad: 12,
      },
      {
        id: 'before-first-message',
        caption: '**Before the first message.** Project-level sections only.',
        ...PANEL,
        setup: async ({ page, vars }) => {
          await page.getByTestId('sidebar-action-new-thread').click();
          await page.getByTestId('welcome-project').click();
          await page.getByTestId(`welcome-project-${vars['project']}`).click();
          await page.getByTestId('session-panel-tasks-new').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
];
