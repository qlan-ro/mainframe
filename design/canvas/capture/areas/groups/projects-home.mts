import { openHome } from '../../../../../packages/e2e/helpers/tauri/pages.js';
import { useMockByDefault } from '../../../../../packages/e2e/helpers/tauri/setup.js';
import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { parkPointer, renameChat, seedWorkbench, stubUsage } from '../../seed.mts';
import type { CaptureArea } from '../../types.mts';

const TODAY = ['Reply to the printer about the proofs', 'Read the refund proposal', 'Book the train to Cluj'];

export function addHome(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-Home',
    title: 'Home',
    subtitle: 'The personal page: the day’s list and what waits in every project, beside its own chat.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Home',
    launch: { recordingKey: 'permissions-interactive' },
    before: stubUsage,
    seed: async ({ page, vars }) => {
      await useMockByDefault();
      const { chats } = await seedWorkbench(page);
      vars.waiting = chats.at(-1)!;
      await openHome(page);
      await parkPointer(page);
    },
    states: [
      { id: 'empty', caption: '**Nothing planned, nothing waiting.** The day is on the left, its chat on the right.' },
      {
        id: 'day',
        caption: '**A day under way.** Needs you lists what waits, and the sidebar counts it.',
        setup: async ({ page, vars }) => {
          await page.locator(`[data-testid="sessions-row"][data-chat-id="${vars.waiting}"]`).click();
          await page.locator(`[data-chat-column][data-conversation="${vars.waiting}"]`).waitFor();
          await sendMessage(page, 'Create a file at /tmp/mf-e2e-test.txt with content "hello"');
          await page.getByTestId('chat-permission-gate').waitFor({ timeout: 45_000 });
          await renameChat(page, vars.waiting!, 'Write the release notes');
          await openHome(page);
          for (const title of TODAY) {
            await page.getByTestId('my-work-add-title').fill(title);
            await page.getByTestId('my-work-add').click();
            await page.getByTestId('today').getByText(title).waitFor();
          }
          await page.getByTestId('today').getByRole('checkbox').first().click();
          await parkPointer(page);
        },
      },
    ],
  });
}
