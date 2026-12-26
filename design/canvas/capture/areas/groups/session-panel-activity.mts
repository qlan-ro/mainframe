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
        caption:'**Activity at a glance.** What needs you stays visible.',
        crop:'session-panel-card-activity',pad:12,
      },
      {
        id: 'every-kind',
        setup:async({page})=>{
          const toggle=page.getByTestId('session-panel-activity-toggle');
          if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
          await parkPointer(page);
        },
        caption:
          '**Ongoing work.** Needs you first, then running, queued, scheduled. Finished work waits under Earlier with its failed count.',
        crop: 'session-panel-card-activity',
        pad: 12,
      },
      {
        id: 'workflow',
        caption:
          '**A workflow unfolds.** Its phases, the running phase’s agents, and Stop where the adapter can stop a task (the mock one can’t). Agent groups unfold too.',
        crop: 'session-panel-card-activity',
        pad: 12,
        setup: async ({ page }) => {
          await page.getByTestId('session-panel-activity-task:wf1').click();
          await parkPointer(page);
        },
      },
      {
        id: 'earlier',
        caption: '**Earlier open.** The kind icon stays; the value is the time it ended, or failed, stopped, removed.',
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
        caption:
          '**Hover or focus.** A row that can be stopped shows Stop in place of its value (until K4), and a background command its full output.',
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
        caption: '**A background command’s menu** has its full output, until its transcript row shows it.',
        crop: [960, 48, 480, 852],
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
        crop: [960, 48, 480, 852],
        setup: async ({ page }) => {
          await page.keyboard.press('Escape');
          await page.getByTestId('session-panel-output-dialog').waitFor({ state: 'detached' });
          await page.getByTestId('session-panel-activity-delegated:task-1').click({ button: 'right' });
          await page.getByTestId('session-panel-activity-stop-delegated:task-1').waitFor();
        },
      },
    ],
  },
  {
    board: 'Chat-SessionPanel-ActivitySection',
    before: (page) => stubSession(page),
    seed: (ctx) => seedSession(ctx),
    states: [{ id: 'empty', caption: '**Nothing yet.**', crop: 'session-panel-card-activity', pad: 12 }],
  },
];
