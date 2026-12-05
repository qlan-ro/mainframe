import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import type { CaptureContext, CaptureGroup, Crop } from '../../types.mts';

async function plainList(page: Page, showRunningSteps = true): Promise<void> {
  await stubUsage(page);
  await page.addInitScript(
    (steps) =>
      localStorage.setItem(
        'mf:ui-prefs',
        JSON.stringify({ state: { transcriptScroller: 'plain', showRunningSteps: steps }, version: 10 }),
      ),
    showRunningSteps,
  );
}

const LIVE_PROMPT = 'Fix the capsule and run the tests.';
/** The chat column of the default window. */
const LIVE_COLUMN: Crop = [317, 48, 824, 852];

/** One held turn: the recording stops where the state is, and nothing more comes for an hour. */
function live(
  recordingKey: string,
  id: string,
  caption: string,
  shown: (page: Page) => Promise<void>,
  showRunningSteps = true,
) {
  return {
    board: 'Chat-States-Live',
    launch: { recordingKey, mockMaxDelayMs: 3_600_000 },
    before: (page: Page) => plainList(page, showRunningSteps),
    seed: async ({ page }: CaptureContext) => {
      await seedWorkbench(page);
    },
    states: [
      {
        id,
        caption,
        crop: LIVE_COLUMN,
        // A phase holds for a second before the next one shows.
        wait: 1500,
        setup: async ({ page }: CaptureContext) => {
          await sendMessage(page, LIVE_PROMPT);
          await shown(page);
          await parkPointer(page);
        },
      },
    ],
  };
}

/** The running turn's progress indicator, in a phase. */
const progress = (page: Page, phase: string) =>
  page.locator(`[data-testid="chat-turn-progress"][data-phase="${phase}"]`).waitFor({ state: phase === 'hidden' ? 'attached' : 'visible' });

/** The last turn is off screen, so the virtualized list has no row for it, until the thread is scrolled to it. */
export const liveGroups: CaptureGroup[] = [
  live(
    'transcript-live-sent',
    'sent',
    '**Sent.** The progress indicator shows at once, below the message sent: Thinking.',
    (page) => progress(page, 'label'),
  ),
  live(
    'transcript-live-working',
    'working',
    '**Working.** Each call is its own row as it comes: two settled, the third running with its spinner. That row shows the turn works, so the indicator takes no space.',
    async (page) => {
      await page.getByTestId('chat-row-toolu_live_3').waitFor();
      await progress(page, 'hidden');
    },
  ),
  live(
    'transcript-live-working',
    'working-grouped',
    '**Working, with “Show steps while a turn runs” off.** A run of calls is one row, live: the running command’s icon and words, sweeping. That row shows the turn works, so the indicator hides.',
    async (page) => {
      await page.locator('[data-testid^="chat-step-group-"]').first().waitFor();
      await progress(page, 'hidden');
    },
    false,
  ),
  live(
    'transcript-live-thinking',
    'thinking',
    '**Thinking.** The calls are over and each row says what it did; after a quiet second the indicator says Thinking.',
    (page) => progress(page, 'label'),
  ),
  live(
    'transcript-live-writing',
    'writing',
    '**Writing.** The text streams, so the indicator says nothing and takes no space; a running row hides it too, and a quiet second brings Thinking back.',
    (page) => progress(page, 'hidden'),
  ),
];
