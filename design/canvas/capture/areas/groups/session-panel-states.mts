import { LIVE_TASKS } from './session-panel-fixtures.mts';
import { openSession, parkPointer, reload } from '../../seed.mts';
import {
  panelCrop,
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
          '**The session panel.** Its title and the Sections button, then what this session has. The plan is folded to its current step.',
        crop: panelCrop,
      },
      {
        id: 'sections-menu',
        caption: '**Sections menu.** Each section on or off, remembered for this viewer.',
        crop: [960, 0, 480, 640],
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-sections-menu').click();
          await page.getByTestId('session-panel-sections-menu-tasks').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'sections-off',
        caption: '**Four sections turned off.** The others move up.',
        crop: panelCrop,
        setup: async ({ page }) => {
          for (const key of ['launch', 'memory', 'skills', 'tasks'])
            await page.getByTestId(`session-panel-sections-menu-${key}`).click();
          await closeMenu(page);
        },
      },
      {
        id: 'plan-open',
        caption: '**Plan and files open.** Every step with its state; every file with why it is here.',
        crop: panelCrop,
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
        id: 'before-first-message',
        caption: '**Before the first message.** Only what belongs to the project.',
        crop: panelCrop,
        setup: async ({ page, vars }) => {
          await page.getByTestId('sidebar-action-new-thread').click();
          await page.getByTestId('welcome-project').click();
          await page.getByTestId(`welcome-project-${vars['project']}`).click();
          await page.getByTestId('session-panel-tasks-new').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'mixed-task-images',
        caption: 'New task keeps the smaller image and explains why it skipped the larger one.',
        crop: 'session-panel-card-tasks',
        pad: 12,
        setup: async ({ page }) => {
          const input = page.getByTestId('session-panel-tasks-new');
          await input.fill('Check the layout');
          await input.evaluate((field) => {
            const files = new DataTransfer();
            const image = { type: 'image/png' };
            files.items.add(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', image));
            files.items.add(new File(['preview'], 'small.png', image));
            field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true }));
          });
          await page.getByTestId('session-panel-tasks-attachments').waitFor();
          await page.getByTestId('session-panel-tasks-error').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
];
