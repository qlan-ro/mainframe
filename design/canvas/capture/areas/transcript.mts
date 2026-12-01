// Transcript: rows, markers, times and every state of a turn. The turns are the recording `transcript-rows`.
import { sendMessage, waitForIdle } from '../../../../packages/e2e/helpers/tauri/wait.js';
import { createTauriChat } from '../../../../packages/e2e/helpers/tauri/setup.js';
import { parkPointer, renameChat, seedWorkbench, stubUsage } from '../seed.mts';
import type { CaptureArea, CaptureContext, Crop } from '../types.mts';
import type { Locator, Page } from '../../../../packages/e2e/node_modules/@playwright/test/index.mjs';

const TURNS = [
  'Why does the usage capsule stay at 100% after the weekly reset?',
  'Fix it and add a test.',
  'Set up the follow-ups.',
  'Now explore it with an agent.',
];
const VIEWPORT = { width: 1440, height: 1500 };
/** The chat column, from the session header to the composer. */
const COLUMN: Crop = [316, 48, 824, 1452];

async function seedTurns({ page }: CaptureContext): Promise<void> {
  await seedWorkbench(page);
  for (const turn of TURNS) {
    await sendMessage(page, turn);
    await waitForIdle(page);
  }
  await parkPointer(page);
}

/**
 * Sends into a chat that was just created. Its composer can still be the one of the chat shown before, which is
 * replaced with what was typed into it: type again until the field keeps the text.
 */
async function sendWhenReady(page: Page, text: string): Promise<void> {
  const send = page.getByTestId('chat-composer-send');
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.getByTestId('chat-composer-input').first().fill(text);
    await page.waitForTimeout(400);
    if (await send.isEnabled()) break;
  }
  await send.click();
}

const header = (page: Page, index: number) => page.locator('[data-testid^="chat-work-toggle-"]').nth(index);
/** The toggle of a run of calls (a folded group row), in page order. */
const run = (page: Page, index: number) =>
  page.locator('[data-testid^="chat-step-group-"][data-testid$="-toggle"]').nth(index);

/**
 * The plain list. `showRunningSteps` is Settings › Chat › "Show steps while a turn runs", on by default: a running
 * turn's calls are a row each; off, a run of them folds into one live row.
 */
async function plainList(page: Page, showRunningSteps = true): Promise<void> {
  await stubUsage(page);
  await page.addInitScript(
    (steps) =>
      localStorage.setItem(
        'mf:ui-prefs',
        JSON.stringify({ state: { plainTranscript: true, showRunningSteps: steps }, version: 10 }),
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
  page.locator(`[data-testid="chat-turn-progress"][data-phase="${phase}"]`).waitFor();

/** The last turn is off screen, so the virtualized list has no row for it, until the thread is scrolled to it. */
async function scrollBottom(page: Page): Promise<void> {
  await page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(300);
}

async function openTurn(page: Page, toggle: Locator): Promise<void> {
  await toggle.scrollIntoViewIfNeeded();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await toggle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await parkPointer(page);
}

async function scrollTop(page: Page): Promise<void> {
  await page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollTo(0, 0));
  await parkPointer(page);
}

const area: CaptureArea = {
  boards: [
    {
      file: 'Chat-Thread',
      title: 'Chat — transcript',
      subtitle: 'One work row per turn, events as pills, times in hover footers (T1–T1g).',
      width: 2600,
    },
    { file: 'Chat-Window', title: 'Chat — populated window', width: 1440, bare: true },
    {
      file: 'Chat-States',
      title: 'Chat — transcript states',
      subtitle: 'Rows opened, markers opened, footers and failures.',
      width: 2600,
    },
    {
      file: 'Chat-States-Failures',
      title: 'Chat — failed work',
      subtitle: 'Failed steps are muted rose (`fail`, S6). Red stays inside terminal text.',
      width: 1900,
    },
    {
      file: 'Chat-States-Live',
      title: 'Chat — a turn at work',
      subtitle: 'The plain list: the work row says what the turn is doing, and a run of calls is one row (T1h).',
      width: 1900,
    },
  ],
  groups: [
    {
      board: 'Chat-Thread',
      launch: { recordingKey: 'transcript-rows' },
      viewport: VIEWPORT,
      before: stubUsage,
      seed: (ctx) => seedTurns(ctx),
      states: [
        {
          id: 'at-rest',
          caption: '**A thread at rest.** One work row per turn, folded; a retried failure reads “1 failed, retried”.',
          crop: COLUMN,
          setup: async ({ page }) => scrollTop(page),
        },
        {
          id: 'rows',
          caption:
            '**The work, open.** Calls in a row are one row that says what they did and counts its steps and failures (T1h). Prose between them stays a line.',
          crop: COLUMN,
          setup: async ({ page }) => openTurn(page, header(page, 1)),
        },
        {
          id: 'run',
          caption:
            '**A run, open.** Each call has a glyph, verb, target and receipt; a command that says what it is for is named by that.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await run(page, 1).click();
            await parkPointer(page);
          },
        },
        {
          id: 'markers',
          caption: '**Markers.** Skills, schedules, monitors, worktrees and notifications stay outside the fold.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await run(page, 1).click();
            await page.getByTestId('chat-marker-skill').scrollIntoViewIfNeeded();
            await parkPointer(page);
          },
        },
        {
          id: 'rows-dark',
          caption: '**Dark.**',
          crop: COLUMN,
          theme: 'dark',
          setup: async ({ page }) => openTurn(page, header(page, 1)),
        },
      ],
    },
    {
      // A delegated task came back: its result is in its own row, and the header has no tasks chip (S4, T1f).
      board: 'Chat-Window',
      launch: { recordingKey: 'mcp-delegate' },
      before: stubUsage,
      seed: async ({ page }) => {
        const { atlas } = await seedWorkbench(page);
        const parent = await createTauriChat(page, atlas, 'acceptEdits');
        await sendWhenReady(page, 'Delegate a race review of the diff to a child chat');
        await page.getByText('The child chat found no data races in the diff.').waitFor({ timeout: 60_000 });
        await waitForIdle(page, 60_000);
        await renameChat(page, parent, 'Race review of the diff');
        await openTurn(page, header(page, 0));
      },
      states: [{ id: 'chat-window' }],
    },
    {
      board: 'Chat-States',
      launch: { recordingKey: 'transcript-rows' },
      viewport: VIEWPORT,
      before: stubUsage,
      seed: (ctx) => seedTurns(ctx),
      states: [
        {
          id: 'diff',
          caption: '**An edit, open.** Ink on the tint; colour only in the +/− column.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await openTurn(page, header(page, 1));
            // The two edits are one run: open it, then the edits in it.
            await run(page, 0).click();
            await page
              .locator('[data-testid^="chat-row-"] > [data-file-path$="codex.ts"] [aria-expanded]')
              .first()
              .click();
            await page
              .locator('[data-testid^="chat-row-"] > [data-file-path$="codex.test.ts"] [aria-expanded]')
              .click();
            await parkPointer(page);
          },
        },
        {
          id: 'marker-open',
          caption: '**A marker, open.** The skill’s SKILL.md in a card under its pill.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await page.getByTestId('chat-marker-skill').click();
            await page.getByTestId('chat-marker-cronlist').click();
            await parkPointer(page);
          },
        },
        {
          id: 'agent-open',
          caption:
            '**A sub-agent, open.** Prompt, steps and Result. A resumed agent’s card shows its own round’s report.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await scrollBottom(page);
            await openTurn(page, page.locator('[data-testid^="chat-work-toggle-"]').last());
            await page.getByTestId('chat-row-toolu_row_agent-toggle').click();
            await parkPointer(page);
          },
        },
        {
          id: 'footer',
          caption: '**The footer.** Time, Copy, Fork and More, on hover or keyboard focus.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await scrollTop(page);
            await page.getByTestId('chat-assistant-message').first().hover();
          },
        },
      ],
    },
    {
      board: 'Chat-States-Failures',
      launch: { recordingKey: 'bash-exit-code' },
      before: stubUsage,
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await sendMessage(page, 'Run the test suite, then run a bad command');
        await waitForIdle(page);
        await parkPointer(page);
      },
      states: [
        { id: 'failed-tool', caption: '**A failed step.** The header counts it in rose.', crop: [317, 48, 824, 852] },
        {
          id: 'failed-tool-open',
          caption:
            '**Opened on it.** The last failure opens when the turn ends with no later success. The terminal keeps its own red.',
          crop: [317, 48, 824, 852],
          setup: async ({ page }) => {
            await page.locator('[data-testid^="chat-work-failed-"]').first().click();
            await page.waitForTimeout(2400);
            await parkPointer(page);
          },
        },
      ],
    },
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
  ],
};

export default area;
