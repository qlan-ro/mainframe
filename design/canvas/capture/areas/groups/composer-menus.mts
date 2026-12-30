import { sendMessage } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { parkPointer } from '../../seed.mts';
import type { CaptureGroup } from '../../types.mts';
import { field, around, before, seed, CAPSULE_PNG, turn, menu } from './composer-fixtures.mts';

export const groups: CaptureGroup[] = [
  {
    board: 'Chat-ComposerMenus',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000, mockSwitch: true },
    before,
    seed,
    states: [
      menu(
        'project',
        '**Project.** Search recent projects, work without one or create a project.',
        async ({ page, vars }) => {
          await page.getByTestId('sidebar-action-new-thread').click();
          await page.getByTestId('sessions-welcome').waitFor();
          await page.getByTestId('welcome-project').click();
          await page.getByTestId(`welcome-project-${vars['project']}`).click();
          await page.getByTestId('composer-branch-picker').waitFor();
          await page.getByTestId('welcome-project').click();
        },
      ),
      menu('branch', '**Branch.** Search for a branch or type a new name.', async ({ page }) => {
        await page.getByTestId('composer-branch-picker').click();
        await page.getByTestId('composer-branch-option-main').waitFor();
      }),
      menu('branch-name', '**New branch.** A name without a match offers a new worktree.', async ({ page }) => {
        await page.getByTestId('composer-branch-picker').click();
        await page.getByTestId('composer-branch-search').fill('fix/quota-window');
        await page.getByTestId('composer-branch-create').waitFor();
      }),
      menu('branch-worktree', '**New worktree.** Choose a branch for the new folder.', async ({ page }) => {
        await page.getByTestId('composer-branch-picker').click();
        await page.getByTestId('composer-branch-new-worktree').click();
      }),
      menu('model-draft', '**Before the first message**, choose a provider by its icon.', async ({ page }) => {
        await page.getByTestId('composer-model-select').click();
      }),
      menu(
        'add',
        '**`+`**: attach files, mention a file or agent, or run a command or skill (C4).',
        async ({ page }) => {
          await page.getByTestId('composer-add-menu').click();
        },
        120,
      ),
      menu(
        'permissions',
        '**Permissions**, least to most permissive.',
        async ({ page }) => {
          await page.getByTestId('composer-permission-mode-select').click();
        },
        260,
      ),
      {
        id: 'unattended-confirm',
        caption: '**Unattended asks once per session** (C13).',
        crop: [317, 0, 1123, 900],
        setup: async ({ page }) => {
          await page.getByTestId('composer-permission-mode-select-option-yolo').click();
          await page.getByTestId('composer-unattended-confirm').waitFor();
        },
        wait: 500,
      },
      {
        id: 'model-session',
        caption: '**During a chat.** Choose a provider to see its models and what switching will share.',
        crop: around(420),
        wait: 500,
        setup: async ({ page, vars }) => {
          await page.getByTestId('composer-unattended-confirm-cancel').click();
          await page.locator(`[data-testid="sessions-row"][data-chat-id="${vars['chat']}"]`).click();
          await page.locator(`[data-chat-column][data-conversation="${vars['chat']}"]`).waitFor();
          await turn(page, 'Where does the quota reset?');
          await page.getByTestId('composer-model-select').click();
        },
      },
      menu(
        'model-other',
        '**Browsing another provider** keeps the current model until you choose one.',
        async ({ page }) => {
          await page.getByTestId('composer-model-select').click();
          await page.getByTestId('composer-adapter-select-option-mock-cli-b').click();
        },
      ),
      menu(
        'worktree',
        '**Where it runs** (K8): isolate the session in a worktree.',
        async ({ page }) => {
          await page.getByTestId('composer-worktree-trigger').click();
          await page.getByTestId('composer-worktree-branch-name').waitFor();
        },
        260,
      ),
      menu(
        'branches',
        '**Branch.** Switch branches from the bottom of the chat.',
        async ({ page }) => {
          await page.getByTestId('composer-branch').click();
          await page.getByTestId('git-branch-popover').waitFor();
        },
        320,
      ),
      menu(
        'model-locked',
        '**Running**: the model is locked, readable, and says when it applies (C5).',
        async ({ page }) => {
          await turn(page, 'Read the tests around it');
          await turn(page, 'Write the missing test');
          await sendMessage(page, 'Fix the reset');
          await page.getByTestId('chat-composer-cancel').waitFor();
          await page.getByTestId('composer-model-select').hover();
          await page.getByRole('tooltip').waitFor();
        },
        60,
      ),
    ],
  },
  {
    board: 'Chat-ComposerSteer',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      const { page } = ctx;
      await turn(page, 'Where does the quota reset?');
      await turn(page, 'Read the tests around it');
      await turn(page, 'Write the missing test');
      await sendMessage(page, 'Fix the reset');
      await page.getByTestId('chat-composer-cancel').waitFor();
      await field(page).fill('Also cover the DST case');
      const chooser = page.waitForEvent('filechooser');
      await page.getByTestId('composer-add-menu').click();
      await page.getByTestId('composer-add-attachment').click();
      await (
        await chooser
      ).setFiles({
        name: 'quota-reset.png',
        mimeType: 'image/png',
        buffer: CAPSULE_PNG,
      });
      await page.getByTestId('composer-attachment-tile').waitFor();
    },
    states: [
      {
        id: 'attachment-steer',
        caption:
          '**Steer with an image.** ↑ and Enter queue it; ⌥↵ sends it into the running turn. ⌘. still stops it (C9).',
        setup: async ({ page }) => {
          await field(page).focus();
          await parkPointer(page);
        },
      },
      {
        id: 'attachment-steer-fallback',
        caption:
          '**Queued with an image.** The agent couldn’t take the attachment mid-turn. The message waits for the next turn.',
        setup: async ({ page }) => {
          await field(page).press('Alt+Enter');
          await page.getByTestId('chat-queued-message').filter({ hasText: 'Also cover the DST case' }).waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'attachment-back',
        caption: '**Edit a queued message.** The text and image return to the message box.',
        setup: async ({ page }) => {
          await page.getByText('Trying again without steering', { exact: true }).waitFor({ state: 'hidden' });
          await page.getByTestId('chat-queued-edit').click();
          await page.getByTestId('composer-attachment-tile').waitFor();
          await parkPointer(page);
        },
      },
    ],
  },
  // ── One turn ─────────────────────────────────────────────────────────────
  {
    board: 'Chat-ComposerFlow',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      const { page } = ctx;
      await turn(page, 'Where does the quota reset?');
      await turn(page, 'Read the tests around it');
      await turn(page, 'Write the missing test');
    },
    states: [
      {
        id: 'running',
        caption:
          '**1. Running.** With the field empty, Stop takes Send’s place; the placeholder says what Enter does (C7, C8).',
        crop: around(120),
        setup: async ({ page }) => {
          await sendMessage(page, 'Fix the reset');
          await page.getByTestId('chat-composer-cancel').waitFor();
          await page.waitForTimeout(400);
          await parkPointer(page);
        },
      },
      {
        id: 'running-typed',
        caption: '**2. Typing.** Stop gives way to one ↑ that does what Enter does; ⌘. still stops (C9).',
        crop: around(40),
        setup: async ({ page }) => field(page).fill('Also cover the DST case'),
      },
      {
        id: 'queued',
        caption: '**3. Queued.** Numbered rows at the top of the card. Point at one to edit or remove it (C10).',
        crop: around(40),
        setup: async ({ page }) => {
          await page.keyboard.press('Enter');
          await page.getByTestId('chat-queued-message').first().waitFor();
          await field(page).fill('Then open a PR');
          await page.keyboard.press('Enter');
          await page.getByTestId('chat-queued-message').nth(1).waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'editing',
        caption: '**4. Taking a message back.** The pencil returns it to the field.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-queued-edit').last().click();
          await page.getByTestId('chat-queued-message').nth(1).waitFor({ state: 'detached' });
        },
      },
      {
        id: 'stopped',
        caption: '**5. Stopped** from the empty field. Both messages come back to the field.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.keyboard.press('Enter');
          await page.getByTestId('chat-queued-message').nth(1).waitFor();
          await page.getByTestId('chat-composer-cancel').click();
          await page.getByTestId('composer-stopped').waitFor();
          await page.getByTestId('chat-composer-cancel').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
        wait: 1_500,
      },
    ],
  },
  // ── Focus and gates ──────────────────────────────────────────────────────
];
