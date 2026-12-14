import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import type { CaptureContext, CaptureGroup, Crop } from '../../types.mts';

async function separateSteps(page: Page): Promise<void> {
  await stubUsage(page);
  await page.addInitScript(() =>
    localStorage.setItem('mf:ui-prefs', JSON.stringify({ state: { showRunningSteps: true }, version: 10 })),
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
  before = stubUsage,
) {
  return {
    board: 'Chat-States-Live',
    launch: { recordingKey, mockMaxDelayMs: 3_600_000 },
    before,
    seed: async ({ page }: CaptureContext) => {
      await seedWorkbench(page);
    },
    states: [
      {
        id,
        caption,
        crop: LIVE_COLUMN,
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

export const liveGroups: CaptureGroup[] = [
  live(
    'transcript-live-sent',
    'sent',
    '**Sent.** Thinking appears below the message.',
    (page) => progress(page, 'label'),
  ),
  live(
    'transcript-live-working',
    'working-grouped',
    '**Grouped steps (default).** One expandable row shows the command running now.',
    async (page) => {
      await page.getByTestId('chat-step-group-toolu_live_1-toggle').getByText('Run the quota tests').waitFor();
      await progress(page, 'hidden');
    },
  ),
  live(
    'transcript-live-working',
    'working',
    '**Separate steps (opt-in).** With “Show steps while a turn runs” on, two finished calls sit above the running command.',
    async (page) => {
      await page.getByTestId('chat-row-toolu_live_3').waitFor();
      await progress(page, 'hidden');
    },
    separateSteps,
  ),
  live(
    'transcript-live-thinking',
    'thinking',
    '**Thinking.** After five quiet seconds, the group row shows Thinking in place of the last command.',
    (page) => page.getByRole('button', { name: 'Thinking', exact: true }).waitFor(),
  ),
  live(
    'transcript-live-writing',
    'writing',
    '**Writing.** Thinking disappears as the reply streams in.',
    async (page) => {
      await page.getByText('The capsule now reads a past reset as 0%.').waitFor();
      await progress(page, 'hidden');
    },
  ),
];
