import { openView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { addEditor, step } from './groups/automation-editor.mts';
import { addRuns } from './groups/automation-runs.mts';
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
        await openView(page, 'automations');
      },
      states: [
        {
          id: 'editor-issues',
          caption:
            '**Editor, steps to fix.** What is missing stands beside each step’s name. The bar below counts the steps and names them.',
          setup: async ({ page }) => {
            await page.getByTestId('automations-sidebar-new').click();
            await step(page, 'verb-notify');
            await page.getByTestId('automations-editor-issues').waitFor();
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
        await openView(page, 'automations');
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
]) {
  addStaticState(area, file, title, async ({ page }) => {
    await openView(page, 'automations');
    if (file === 'Automations-Empty') {
      await page.getByTestId('automations-editor').waitFor();
      await page.getByTestId('automations-editor-cancel').click();
      await page.getByTestId('automations-empty-new').waitFor();
      return;
    }
    await page.getByTestId('automations-sidebar-new').click();
    await page.getByTestId('automations-editor').waitFor();
  });
}

addStaticState(area, 'Automations-Delete', 'Delete an automation', async ({ page, vars }) => {
  const id = await createTauriAutomation({ name: 'Weekly release summary', projectId: vars.atlas });
  await openView(page, 'automations');
  await page.getByTestId('automations-sidebar-row-' + id).click();
  await page.getByTestId('automations-details-delete').click();
  await page.getByTestId('automations-delete-confirm').waitFor();
});

addRuns(area);
addEditor(area);
export default area;
