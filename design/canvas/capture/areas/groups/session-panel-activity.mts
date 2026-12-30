import { expandActivity } from '../../../../../packages/e2e/helpers/tauri/activity.js';
import { FINISHED_TASKS, LIVE_TASKS } from './session-panel-fixtures.mts';
import { parkPointer } from '../../seed.mts';
import { TALL, stubSession, seedSession, SCHEDULE_TURN } from './session-panel-seed.mts';
import type { CaptureArea } from '../../types.mts';

export const groups: CaptureArea['groups'] = [
  {
    board: 'Chat-SessionPanel-ActivitySection',
    viewport: TALL,
    launch: { recordingKey: 'schedule-pills' },
    before: (page) => stubSession(page, { tasks: () => [...LIVE_TASKS(), ...FINISHED_TASKS()], children: true }),
    seed: (ctx) => seedSession(ctx, SCHEDULE_TURN),
    states: [
      {
        id: 'collapsed',
        caption:
          '**Folded.** The agents stay in view while one needs you. The counts say what else runs, waits or failed.',
        crop: 'session-panel-card-activity',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-toggle').click();
          await parkPointer(page);
        },
      },
      {
        id: 'every-kind',
        setup: async ({ page }) => {
          await expandActivity(page);
          await parkPointer(page);
        },
        caption:
          '**Ongoing work.** Agents come first, then running and scheduled work. Finished work waits under Earlier with its failed count.',
        crop: 'session-panel-card-activity',
        pad: 12,
      },
      {
        id: 'workflow',
        caption: '**A workflow unfolds.** Its phases, and the agents of the running one, each with its state and time.',
        crop: 'session-panel-card-activity',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-task:wf1').click();
          await parkPointer(page);
        },
      },
      {
        id: 'earlier',
        caption: '**Earlier open.** Each row says when it ended, or that it failed, stopped or was removed.',
        crop: 'session-panel-card-activity',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-task:wf1').click();
          await page.getByTestId('session-panel-activity-earlier').click();
          await parkPointer(page);
        },
      },
      {
        id: 'row-stop',
        caption: '**Hover or focus.** A row that can be stopped shows Stop in place of its value.',
        crop: 'session-panel-card-activity',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-earlier').click();
          await page.getByTestId('session-panel-activity-delegated:task-1').hover();
          // The row's own tooltip would cover the rows below it.
          await page.addStyleTag({ content: '[data-slot="tooltip-content"]{display:none}' });
        },
      },
      {
        id: 'command-menu',
        caption: '**A background command’s menu** also has its full output.',
        crop: [960, 0, 480, 640],
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-task:c1').click({ button: 'right' });
          await page.getByTestId('session-panel-activity-output-task:c1').waitFor();
        },
      },
      {
        id: 'command-output',
        caption:
          '**Full output.** Up to its last 1 MB; it says when the start is left out. It stays open when the command ends.',
        crop: 'session-panel-output-dialog',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-output-task:c1').click();
          await page.getByTestId('session-panel-output-text').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'row-menu',
        caption:
          '**Right-click.** Stop while the work can be stopped, and Show in transcript where the history holds its call (not for this task).',
        crop: [960, 0, 480, 640],
        setup: async ({ page }) => {
          await page.keyboard.press('Escape');
          await page.getByTestId('session-panel-output-dialog').waitFor({ state: 'detached' });
          await page.getByTestId('session-panel-activity-delegated:task-1').click({ button: 'right' });
          await page.getByTestId('session-panel-activity-stop-delegated:task-1').waitFor();
        },
      },
    ],
  },
];
