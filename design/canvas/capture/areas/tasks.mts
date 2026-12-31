import { openView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { addTasks, reopen } from './groups/tasks.mts';
import { escape, fail, parkPointer, seedWorkbench, stubUsage } from '../seed.mts';
import { settled } from '../settled.mts';
import type { CaptureArea } from '../types.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Tasks-Errors',
      title: 'Tasks — field focus and errors',
      subtitle: 'The label field’s focus line, and a repository that could not be read.',
      width: 3072,
    },
  ],
  groups: [
    {
      board: 'Tasks-Errors',
      before: async (page) => {
        await stubUsage(page);
        await fail(page, /remotes/, 'Could not read the project’s git remotes.');
      },
      seed: async (ctx) => {
        ctx.vars['atlas'] = (await seedWorkbench(ctx.page)).atlas;
        await openView(ctx.page, 'tasks');
        await ctx.page.getByTestId('tasks-board').waitFor();
      },
      states: [
        {
          id: 'label-focus',
          caption: '**New task, labels focused.** The whole field carries the focus line (C3).',
          setup: async ({ page }) => {
            await page.getByTestId('tasks-sidebar-new').click();
            await page.getByTestId('tasks-edit-title').fill('Fix the login redirect');
            await settled(page);
            await page.getByTestId('tasks-label-input').click();
          },
          wait: 800,
        },
        {
          id: 'remotes-error',
          caption: '**Remotes not readable.** The reason is muted rose (`fail`, S6).',
          setup: async ({ page, vars }) => {
            await page.keyboard.press('Escape');
            await page.getByTestId('tasks-edit-title').waitFor({ state: 'detached' });
            await reopen(page);
            await page.getByTestId('tasks-filter-project').click();
            await page.getByTestId(`tasks-filter-opt-${vars['atlas']}`).click();
            await escape(page);
            await page.getByTestId('tasks-github-link').click();
            await page.getByTestId('tasks-github-link-dialog').waitFor();
            await parkPointer(page);
          },
          wait: 800,
        },
      ],
    },
  ],
};

addTasks(area);
export default area;
