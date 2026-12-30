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
const REVIEW = /\/move\/review$/;
const EXPORT = /\/move\/export-stream$/;
const FILES = ['cart.ts', 'discount.ts', 'invoice.ts', 'receipt.ts', 'total.ts'];
const inProject = (file: string) => path.join(WORK_DIR, 'projects', 'atlas-web', file);

async function openMenu(page: Page) {
  await page.getByTestId('chat-header-title').click();
  await page.getByTestId('session-action-hand-off').waitFor();
}
async function openDialog(page: Page) {
  await openMenu(page);
  await page.getByTestId('session-action-hand-off').click();
}
const closeDialog = (page: Page) => page.getByTestId('hand-off-cancel').click();

/** It opens on the one other worker. Its project isn't known yet, so both boxes show. */
async function choose(page: Page, projectId: string) {
  await page.getByTestId('session-action-hand-off').click();
  await page.getByTestId('hand-off-project').click();
  await page.getByTestId('hand-off-project-' + projectId).click();
  await page.getByTestId('hand-off-provider').getByText('Mock').waitFor();
}

/** Remembers the project there, as a finished move does. */
async function rememberProject(page: Page, projectId: string) {
  await page.getByTestId('hand-off-to').click();
  const option = page.locator('[data-testid^="hand-off-to-worker:"]');
  const worker = (await option.getAttribute('data-testid'))!.replace('hand-off-to-worker:', '');
  await page.keyboard.press('Escape');
  await page.evaluate(
    ([key, project]) => localStorage.setItem('mf:worker-bindings', JSON.stringify({ [key!]: project })),
    [JSON.stringify(['local', projectId, worker]), projectId],
  );
}

/** Holds a request of the move until `release`, which answers it or lets the worker drop off. */
async function hold(page: Page, url: RegExp) {
  let release = (_: 'answer' | 'offline') => {};
  const go = new Promise<'answer' | 'offline'>((resolve) => (release = resolve));
  await page.route(url, async (route) => ((await go) === 'answer' ? route.fallback() : route.abort()));
  return { release, end: () => page.unroute(url) };
}
type Held = Awaited<ReturnType<typeof hold>>;

let held: Held;

export function addHandOff(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-HandOff',
    title: 'Hand off a session',
    subtitle:
      'To another worker of yours. One dialog says what goes along, then the session moves while you go on working.',
    width: 6144,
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
        id: 'menu',
        caption: '**Session menu.** Click the session name to hand it off.',
        setup: ({ page }) => openMenu(page),
      },
      {
        id: 'choose',
        caption: '**Where to.** The project there and the provider that continues, while it checks what goes along.',
        setup: async ({ page, vars }) => {
          held = await hold(page, REVIEW);
          await choose(page, vars.atlas!);
          await page.getByTestId('hand-off-checking').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'review',
        caption: '**What goes along.** The branch and files, a warning about secrets, and what stays.',
        setup: async ({ page }) => {
          held.release('answer');
          await page.getByTestId('hand-off-contents').waitFor();
          await held.end();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'kept',
        caption: '**Keep it here.** The file stays on this worker, with Undo.',
        setup: async ({ page }) => {
          await page.getByTestId('hand-off-keep-here').click();
          await page.getByTestId('hand-off-kept').waitFor();
          await page.locator('[data-testid="hand-off-confirm"]:enabled').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'known',
        caption: '**Known already.** One sentence instead of the boxes. A long list folds into its count.',
        setup: async ({ page, vars }) => {
          await rememberProject(page, vars.atlas!);
          await closeDialog(page);
          rmSync(inProject('.env'));
          for (const file of FILES) writeFileSync(inProject(file), 'export {};\n');
          await openDialog(page);
          await page.getByTestId('hand-off-landing').waitFor();
          await page.getByTestId('hand-off-contents').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'moving',
        caption:
          '**On its way.** The dialog closes. A line stands in for the message box, and the sidebar says Moving.',
        setup: async ({ page }) => {
          held = await hold(page, EXPORT);
          await page.getByTestId('hand-off-confirm').click();
          await page.getByTestId('session-moving').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'stayed',
        caption: '**It didn’t work.** The message box is back, with the reason above it.',
        setup: async ({ page }) => {
          held.release('offline');
          await page.getByTestId('session-move-failed').waitFor();
          await held.end();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'problem',
        caption: '**It can’t go.** The reason stands where the choice was made.',
        setup: async ({ page }) => {
          await page.getByTestId('session-move-dismiss').click();
          for (const file of FILES) rmSync(inProject(file));
          symlinkSync('index.ts', inProject('shortcut.ts'));
          await openDialog(page);
          await page.getByTestId('hand-off-problem').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  });
}
