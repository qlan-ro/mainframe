import { daemonFetch } from '../../../../../packages/e2e/fixtures/daemon.js';
import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { escape, parkPointer } from '../../seed.mts';
import { settled } from '../../settled.mts';
import type { CaptureGroup } from '../../types.mts';
import { field, around, before, seed, turn } from './composer-fixtures.mts';

export const groups: CaptureGroup[] = [
  {
    board: 'Chat-ComposerFocus',
    launch: { recordingKey: 'permissions-no-suggestions' },
    before,
    seed,
    states: [
      {
        id: 'focused',
        caption: '**Focused.** The card’s hairline becomes the solid 2 px focus line (C3).',
        crop: around(16),
        setup: async ({ page }) => {
          await field(page).click();
          await page.keyboard.type('Add a test for the greeting');
        },
      },
      {
        id: 'chip-focused',
        caption: '**A toolbar control focused** draws its own line; the card’s stays off.',
        crop: around(16),
        setup: async ({ page }) => {
          await field(page).focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Tab');
        },
      },
      {
        id: 'permission',
        caption:
          '**Permission** (G2): allow once is the default answer; the composer below stays usable, and its Stop ends the turn (C8).',
        crop: around(40),
        setup: async ({ page }) => {
          await field(page).fill('');
          await escape(page);
          await sendMessage(page, 'Write /tmp/mf-e2e-nosuggest.txt');
          await page.getByTestId('chat-permission-gate').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  },
  {
    board: 'Chat-ComposerFocus',
    launch: { recordingKey: 'permissions-many' },
    before,
    seed,
    states: [
      {
        id: 'permission-long',
        caption:
          '**A long list** (G2): the button counts what “always” saves, the answers stay in view while the list scrolls, and hidden characters are spelled out.',
        crop: around(40),
        setup: async ({ page }) => {
          await sendMessage(page, 'Build and test the workspace');
          await page.getByTestId('chat-permission-gate').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'permission-left-out',
        caption: '**What is left out** is named under the list: a wider mode is never saved from a prompt.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-thread-gate-slot').evaluate((slot) => slot.scrollTo(0, slot.scrollHeight));
        },
      },
    ],
  },
  {
    board: 'Chat-ComposerFocus',
    launch: { recordingKey: 'delegate-gate', mockMaxDelayMs: 2_500 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await turn(ctx.page, 'Have another agent check the migration');
    },
    states: [
      {
        id: 'permission-task',
        caption: '**A delegated task asks** (G5): the eyebrow names it, “always” names the rule it saves.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-permission-gate').waitFor();
          // The turn folds its work away when it ends, unless the task asked first.
          await settled(page);
          const work = page.getByRole('button', { name: /^Worked for .*2 agents/ });
          if ((await work.getAttribute('aria-expanded')) === 'false') await work.click();
          await page.getByText('Started 2 agents').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  },
  {
    board: 'Chat-ComposerFocus',
    launch: { recordingKey: 'ask-question-multi' },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await sendMessage(ctx.page, 'Ask me how to ship this');
    },
    states: [
      {
        id: 'question',
        caption: '**Question** (G4): the question is the title; its context sits under it.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-question-gate').waitFor();
          await page.getByTestId('chat-question-option-0-OAuth2').click();
          await parkPointer(page);
        },
        wait: 600,
      },
      {
        id: 'question-multi',
        caption: '**Second question**: select all that apply.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-question-next').click();
          await page.getByTestId('chat-question-option-1-Staging').click();
          await parkPointer(page);
        },
      },
    ],
  },
  {
    board: 'Chat-ComposerFocus',
    launch: { recordingKey: 'composer-plan' },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await daemonFetch(`/api/chats/${ctx.vars['chat']}/config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planMode: true, permissionMode: 'acceptEdits' }),
      });
      await sendMessage(ctx.page, 'Plan the quota fix');
    },
    states: [
      {
        id: 'plan',
        caption: '**Plan** (G3): the mode segment starts on the composer’s own mode.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-plan-gate').waitFor({ timeout: 30_000 });
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  },
];
