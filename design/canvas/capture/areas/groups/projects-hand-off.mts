import { rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openChats } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { renameWorker, mirrorWorker, pairWorker } from '../../../../../packages/e2e/helpers/tauri/workers.js';
import { WORK_DIR } from '../../isolation.mts';
import { parkPointer, renameChat, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext } from '../../types.mts';

type Page = CaptureContext['page'];

/** The other worker is this run's daemon under a second address. */
const HOST = '127.0.0.1:58204';
const WORKER = 'http://' + HOST;
const inProject = (file: string) => path.join(WORK_DIR, 'projects', 'atlas-web', file);

async function choose(page: Page, projectId: string) {
  await page.getByTestId('session-action-hand-off').click();
  await page.getByTestId('hand-off-to').click();
  await page.getByRole('option', { name: 'Studio' }).click();
  await page.getByTestId('hand-off-project').click();
  await page.getByTestId('hand-off-project-' + projectId).click();
  await page.getByTestId('hand-off-provider').getByText('Mock').waitFor();
}

export function addHandOff(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-HandOff',
    title: 'Hand off a chat',
    subtitle: 'To another worker of yours. The review says what goes along before anything moves.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-HandOff',
    launch: { recordingKey: 'messaging' },
    before: stubUsage,
    seed: async ({ page, vars }) => {
      const { atlas, chats } = await seedWorkbench(page);
      vars.atlas = atlas;
      await sendMessage(page, 'What is 2 + 2? Reply with just the number.');
      await waitForIdle(page);
      await renameChat(page, chats.at(-1)!, 'Where is greeting defined?');
      writeFileSync(inProject('index.ts'), 'export const greeting = "good evening";\n');
      writeFileSync(inProject('.env'), 'TOKEN=not-a-real-one\n');
      await mirrorWorker(page, WORKER);
      // It would list this Mac's chats a second time.
      await stub(page, new RegExp(`^${WORKER}/api/chats(\\?|$)`), []);
      await pairWorker(page, WORKER);
      await page.getByTestId('daemon-add-confirm').waitFor({ state: 'detached' });
      await renameWorker(page, HOST, 'Studio');
      await openChats(page);
    },
    states: [
      {
        id: 'choose',
        caption: '**Where to.** A worker, the project there, and the provider that continues.',
        setup: async ({ page, vars }) => {
          await choose(page, vars.atlas!);
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'review',
        caption: '**Review.** The branch and files that go along, a warning about secrets, and what stays.',
        setup: async ({ page }) => {
          await page.getByTestId('hand-off-review').click();
          await page.getByTestId('hand-off-review-body').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'problem',
        caption: '**It can’t go.** The reason stands where the choice was made.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('hand-off-back').click();
          await page.getByTestId('hand-off-cancel').click();
          rmSync(inProject('.env'));
          symlinkSync('index.ts', inProject('shortcut.ts'));
          await choose(page, vars.atlas!);
          await page.getByTestId('hand-off-review').click();
          await page.getByTestId('hand-off-problem').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  });
}
