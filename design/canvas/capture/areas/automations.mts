import { createTauriAutomation } from '../../../../packages/e2e/helpers/tauri/setup.js';
import { addStaticState } from '../static-states.mts';
import { fail, parkPointer, seedWorkbench, stubUsage } from '../seed.mts';
import type { CaptureArea } from '../types.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Automations-Errors',
      title: 'Automations — errors',
      subtitle: 'Errors are muted rose (`fail`, S6).',
      width: 3072,
    },
  ],
  groups: [
    {
      board: 'Automations-Errors',
      before: stubUsage,
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await page.getByTestId('shell-rail-automations').click();
      },
      states: [
        {
          id: 'editor-issues',
          caption: '**Editor, steps to fix.** Marks on the cards and the count at the bottom.',
          setup: async ({ page }) => {
            await page.getByTestId('automations-sidebar-new').click();
            await page.getByTestId('automations-editor-issues').waitFor();
            await parkPointer(page);
          },
          wait: 800,
        },
      ],
    },
    {
      board: 'Automations-Errors',
      before: async (page) => {
        await stubUsage(page);
        await fail(page, /\/api\/automations(\?|$)/, 'The daemon could not read the automations.');
      },
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await page.getByTestId('shell-rail-automations').click();
      },
      states: [
        {
          id: 'list-error',
          caption: '**The list did not load.**',
          crop: [0, 0, 720, 480],
          setup: async ({ page }) => {
            await page.getByTestId('automations-sidebar-error').waitFor();
            await parkPointer(page);
          },
        },
      ],
    },
  ],
};

for (const [file, title] of [
  ['Automations-Empty', 'Automations empty state'],
  ['Automations-Editor', 'Automation editor'],
  ['Automations-Pickers', 'Automation project picker'],
]) {
  addStaticState(area, file, title, async ({ page }) => {
    await page.getByTestId('shell-rail-automations').click();
    if (file === 'Automations-Empty') {
      await page.getByTestId('automations-empty-new').waitFor();
      return;
    }
    await page.getByTestId('automations-sidebar-new').click();
    await page.getByTestId('automations-editor').waitFor();
    if (file === 'Automations-Pickers') await page.getByTestId('automations-editor-project').click();
  });
}

addStaticState(area, 'Automations-Delete', 'Delete an automation', async ({ page, vars }) => {
  const id = await createTauriAutomation({ name: 'Weekly release summary', projectId: vars.atlas });
  await page.getByTestId('shell-rail-automations').click();
  await page.getByTestId('automations-sidebar-row-' + id).click();
  await page.getByTestId('automations-details-delete').click();
  await page.getByTestId('automations-delete-confirm').waitFor();
});

export default area;
