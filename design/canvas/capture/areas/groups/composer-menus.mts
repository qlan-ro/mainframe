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
      menu('project', '**Project** (⌘;): recent first, then “No project”.', async ({ page }) => {
        await page.getByTestId('sidebar-action-new-thread').click();
        await page.getByTestId('composer-branch-picker').waitFor();
        await page.getByTestId('welcome-project').click();
      }),
      menu(
        'branch',
        '**Branch** (K7): search, the branches, then a new worktree or a temporary session.',
        async ({ page }) => {
          await page.getByTestId('composer-branch-picker').click();
          await page.getByTestId('composer-branch-option-main').waitFor();
        },
      ),
      menu('branch-worktree', '**New worktree on**: name the branch it creates.', async ({ page }) => {
        await page.getByTestId('composer-branch-picker').click();
        await page.getByTestId('composer-branch-new-worktree').click();
      }),
      menu('model-draft', '**Model, before the first message**: a tab picks the provider.', async ({ page }) => {
        await page.getByTestId('composer-model-select').click();
      }),
      menu(
        'add',
        '**`+`**: attach files, or mention a file or agent (C4).',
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
        caption:
          '**Model, in a session**: a tab only browses. Picking another provider’s model switches in place (C5).',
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
      menu('model-other', '**Another provider’s tab**, browsed.', async ({ page }) => {
        await page.getByTestId('composer-model-select').click();
        await page.getByTestId('composer-adapter-select-option-mock-cli-b').click();
      }),
      menu(
        'worktree',
        '**Where it runs** (K8): isolate the session in a worktree.',
        async ({ page }) => {
          await page.getByTestId('composer-worktree-trigger').click();
          await page.getByTestId('composer-worktree-tab-new').waitFor();
        },
        260,
      ),
      menu(
        'branches',
        '**Branch**: today’s branch menu, from the bottom strip.',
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
        },
        60,
      ),
      menu(
        'queue-steer',
        '**Queue or Steer** (C9). ⌥↵ does the one Enter doesn’t.',
        async ({ page }) => {
          await field(page).fill('Also cover the DST case');
          await page.getByTestId('chat-composer-send-options').click();
        },
        120,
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
        caption: '**Steer with an image.** Send it into the running turn.',
        setup: async ({ page }) => {
          await page.getByTestId('chat-composer-send-options').click();
          await page
            .getByTestId('chat-composer-send-steer')
            .getByText('Add to the running turn without stopping it')
            .waitFor();
        },
      },
      {
        id: 'attachment-steer-fallback',
        caption: '**Steer fell back to the queue.** The queue row and the toast appear together.',
        setup: async ({ page }) => {
          await page.getByTestId('chat-composer-send-steer').click();
          await page.getByText('Message queued', { exact: true }).waitFor();
          await page.getByTestId('chat-queued-message').first().waitFor();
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
        caption: '**1. Running.** Stop takes Send’s place; the placeholder says what Enter does (C7, C8).',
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
        caption: '**2. Typing.** Queue ↵ with its chevron; Stop stays its own button (C9).',
        crop: around(40),
        setup: async ({ page }) => field(page).fill('Also cover the DST case'),
      },
      {
        id: 'queued',
        caption: '**3. Queued.** Rows at the top of the card, each with edit and remove (C10).',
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
        caption: '**4. Editing a queued message** in the composer; it stays queued.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-queued-edit').first().click();
          await page.getByTestId('chat-composer-edit').waitFor();
        },
      },
      {
        id: 'stopped',
        caption: '**5. Stopped.** The first row says it was not sent, with Send now; the next waits behind it (C10).',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('chat-composer-edit-cancel').click();
          await page.getByTestId('chat-composer-cancel').click();
          await page.getByTestId('chat-queued-send-now').waitFor();
          await page.getByTestId('chat-composer-cancel').waitFor({ state: 'detached' });
          await parkPointer(page);
        },
        wait: 1_500,
      },
    ],
  },
  // ── Focus and gates ──────────────────────────────────────────────────────
];
