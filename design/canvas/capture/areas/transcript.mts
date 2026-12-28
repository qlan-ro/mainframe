import { addMessages } from '../components/boards.mts';
import { addQuestions } from './groups/questions.mts';
// Transcript: rows, markers, times and every state of a turn. The turns are the recording `transcript-rows`.
import { sendMessage, waitForIdle } from '../../../../packages/e2e/helpers/tauri/wait.js';
import { createCaptureChat, parkPointer, renameChat, seedWorkbench, stubUsage } from '../seed.mts';
import type { CaptureArea, CaptureContext, Crop } from '../types.mts';
import { liveGroups } from './groups/transcript-live.mts';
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
  await page.getByTestId('chat-fileref-/atlas/src/quota/use-quota.ts').waitFor();
  await page.getByTestId('chat-fileref-src/quota/codex.ts').waitFor();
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
const checks = (page: Page) => page.getByTestId('chat-step-group-toolu_row_6-toggle');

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
      subtitle: 'The plain transcript list groups consecutive calls by default. Open the group to inspect each step.',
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
            await checks(page).click();
            await parkPointer(page);
          },
        },
        {
          id: 'markers',
          caption: '**Markers.** Schedules, worktrees and notifications stay visible.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await checks(page).click();
            await openTurn(page, header(page, 2));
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
        const parent = await createCaptureChat(page, atlas, 'chat-window', 'acceptEdits');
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
            await page.getByTestId('chat-step-group-toolu_row_4-toggle').click();
            await page.getByTestId('chat-row-toolu_row_4-toggle').click();
            await page.getByTestId('chat-row-toolu_row_5-toggle').click();
            await parkPointer(page);
          },
        },
        {
          id: 'marker-open',
          caption: '**A marker, open.** The skill’s instructions inside its step.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await openTurn(page, header(page, 2));
            await page.getByTestId('chat-marker-skill-toggle').click();
            const events = page.locator('[data-testid^="chat-events-"]').first();
            if (await events.isVisible()) await events.click();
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
        {
          id: 'find',
          caption: '**Find in chat.** Review matching lines, then press Enter to keep reading there.',
          crop: COLUMN,
          setup: async ({ page }) => {
            await page.keyboard.press('Meta+f');
            await page.getByTestId('thread-find-input').fill('quota');
            await page.getByTestId('chat-find-results').waitFor();
            await parkPointer(page);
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
        {
          id: 'failed-tool',
          caption: '**Failed command.** Open the work summary to see the terminal output.',
          setup: async ({ page }) => {
            const toggle = header(page, 0);
            if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
            await parkPointer(page);
          },
          crop: [317, 48, 824, 852],
        },
        {
          id: 'failed-tool-open',
          caption: '**Terminal output.** The missing command returned exit code 127.',
          crop: [317, 48, 824, 852],
          setup: async ({ page }) => {
            await openTurn(page, header(page, 0));
            await page.waitForTimeout(2400);
            await parkPointer(page);
          },
        },
      ],
    },
    ...liveGroups,
  ],
};

addQuestions(area, true);
addMessages(area);
export default area;
