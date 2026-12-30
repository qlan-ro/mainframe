import { activity } from './composer-activity.mts';
import { daemonFetch } from '../../../../../packages/e2e/fixtures/daemon.js';
import { escape, openWorkspaceFiles, parkPointer } from '../../seed.mts';
import type { CaptureGroup } from '../../types.mts';
import { field, around, before, seed, seedTasks, CAPSULE_PNG, turn, narrow } from './composer-fixtures.mts';

export const groups: CaptureGroup[] = [
  // ── New session: the empty state, and the strip with the project and where it runs ──
  {
    board: 'Chat-Composer',
    launch: { recordingKey: 'composer-running' },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await seedTasks(ctx.vars['project']!);
    },
    states: [
      {
        id: 'unassigned',
        caption: '**Choose a project.** The field is ready before a destination is chosen.',
        setup: async ({ page }) => {
          await page.getByTestId('sidebar-action-new-thread').click();
          await page.getByTestId('sessions-welcome').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'empty-no-project',
        caption: '**No project.** The agent works without a repository.',
        crop: around(200),
        setup: async ({ page }) => {
          await page.getByTestId('welcome-project').click();
          await page.getByTestId('welcome-project-picker-no-project').click();
          await page.getByText('No project: the agent works without a repository').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'empty',
        caption: '**A new session is about its project** (K11): where it will run and open tasks to start from.',
        crop: around(420),
        setup: async ({ page, vars }) => {
          await page.getByTestId('welcome-project').click();
          await page.getByTestId(`welcome-project-${vars['project']}`).click();
          await page.getByTestId('sessions-welcome-tasks').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'new-session',
        caption: '**New session.** Project and branch sit above the card (K3); nothing below it yet (K7).',
        crop: around(120),
        setup: async ({ page }) => {
          await page.getByTestId('composer-branch-picker').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'new-session-typed',
        caption: '**Ready to send.** Send turns into a filled ↑; the field draws the card’s focus line (C3, C8).',
        crop: around(40),
        setup: async ({ page }) => {
          await page.locator('[data-testid^="sessions-welcome-task-"]').first().click();
          await field(page).fill('Fix the quota reset after the machine sleeps');
        },
      },
      {
        id: 'new-worktree',
        caption: '**In a new worktree.** The branch part names what it starts from, and the empty state follows (K11).',
        crop: around(420),
        setup: async ({ page }) => {
          await page.getByTestId('composer-branch-picker').click();
          await page.getByTestId('composer-branch-new-worktree').click();
          await escape(page);
        },
      },
      {
        id: 'temporary',
        caption: '**Temporary.** Excludes a worktree; fixed once the session starts.',
        crop: around(40),
        setup: async ({ page }) => {
          await page.getByTestId('composer-branch-picker').click();
          await page.getByTestId('composer-temporary-toggle').click();
          await escape(page);
        },
      },
    ],
  },
  // ── What a draft carries (C14). A preview capture needs the native webview, which the mock has not. ──
  {
    board: 'Chat-Composer',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await turn(ctx.page, 'Where does the quota reset?');
    },
    states: [
      {
        id: 'draft-files',
        caption: '**Files and images**, one card each: extension or thumbnail, name and “Add a note” (C14).',
        crop: around(24),
        setup: async ({ page }) => {
          const chooser = page.waitForEvent('filechooser');
          await page.getByTestId('composer-add-menu').click();
          await page.getByTestId('composer-add-attachment').click();
          await (
            await chooser
          ).setFiles([
            { name: 'quota-trace.log', mimeType: 'text/plain', buffer: Buffer.alloc(14 * 1024, 'x') },
            { name: 'capsule-after-the-weekly-reset.png', mimeType: 'image/png', buffer: CAPSULE_PNG },
          ]);
          await page.getByTestId('composer-attachment-tile').nth(1).waitFor();
          await parkPointer(page);
        },
        wait: 600,
      },
      {
        id: 'draft-code',
        caption: '**A code annotation** from the editor: a card with the file, its lines and the note (C14).',
        crop: around(24),
        setup: async ({ page }) => {
          await openWorkspaceFiles(page, ['index.ts']);
          await page.getByTestId('editor-code').locator('.cm-line').first().click();
          await page.getByTestId('editor-code').locator('.cm-line').first().click({ button: 'right' });
          await page.getByTestId('editor-context-menu-add-context').click();
          await page.getByTestId('composer-note-input').fill('Keep the greeting');
          await page.getByTestId('composer-note-input').press('Enter');
          await page.getByTestId('composer-note-input').waitFor({ state: 'detached' });
          await page.getByTestId('surface-rail-workspace').click();
          await parkPointer(page);
        },
        wait: 600,
      },
      {
        id: 'draft-quote',
        caption: '**A quote** is a card with its note. Where it is from is in its tooltip and its popover.',
        crop: around(24),
        setup: async ({ page }) => {
          await page.getByTestId('chat-assistant-message').last().locator('p').first().selectText();
          await page.mouse.up();
          await page.getByTestId('chat-selection-quote').click();
          await page.getByTestId('composer-quote-card').waitFor();
          await page.keyboard.press('Enter');
          await field(page).fill('And keep the reset time.');
          await parkPointer(page);
        },
        wait: 600,
      },
    ],
  },
  // ── An ongoing session: context ring, permissions, widths ────────────────
  {
    board: 'Chat-Composer',
    launch: { recordingKey: 'composer-running', mockMaxDelayMs: 3_600_000 },
    before,
    seed: async (ctx) => {
      await seed(ctx);
      await turn(ctx.page, 'Where does the quota reset?');
    },
    states: [
      {
        id: 'idle',
        caption:
          '**Idle.** `+` and permissions on the left; context ring, model with its effort, then dictation and Live on the right (C4). Where it runs below (K8).',
        crop: around(40),
        setup: async ({ page }) => parkPointer(page),
      },
      {
        id: 'planning',
        caption: '**Planning** is a status on the permissions, with the mode that follows the plan (C1).',
        crop: around(16),
        setup: async (ctx) => {
          await daemonFetch(`/api/chats/${ctx.vars['chat']}/config`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ planMode: true, permissionMode: 'acceptEdits' }),
          });
          await ctx.page.locator('[data-testid="composer-permission-mode-select"][data-planning]').waitFor();
        },
      },
      {
        id: 'context-warn',
        caption: '**Context at 84 %**: warning colour from 80 % (C2).',
        crop: around(16),
        setup: async ({ page, vars }) => {
          await daemonFetch(`/api/chats/${vars['chat']}/config`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ planMode: false, permissionMode: 'default' }),
          });
          await turn(page, 'Read the tests around it');
          await parkPointer(page);
        },
      },
      {
        id: 'context-critical',
        caption: '**Context at 96 %**: critical from 95 %, and the ring offers “Compact conversation”.',
        crop: around(16),
        setup: async ({ page }) => {
          await turn(page, 'Write the missing test');
          await parkPointer(page);
        },
      },
      {
        id: 'context-details',
        caption: '**Context usage.** Click the percentage to see how many tokens the conversation takes.',
        crop: around(420),
        setup: async ({ page }) => {
          await page.getByTestId('composer-context-percent').click();
          await page.getByTestId('composer-context-header').waitFor();
        },
      },
      {
        id: 'unattended',
        caption: '**Unattended** shows only here: warning ink on a tinted chip (C13).',
        crop: around(16),
        setup: async ({ page }) => {
          await escape(page);
          await page.getByTestId('composer-permission-mode-select').click();
          await page.getByTestId('composer-permission-mode-select-option-yolo').click();
          await page.getByTestId('composer-unattended-confirm-confirm').click();
          await page.getByTestId('composer-unattended-confirm').waitFor({ state: 'detached' });
          await field(page).click();
          await page.getByTestId('composer-permission-mode-select-option-yolo').waitFor({ state: 'hidden' });
          await parkPointer(page);
        },
      },
      narrow(520, '**Under 560 px** the model truncates first.'),
      narrow(380, '**Under 400 px** model and permissions are one chip; only the model name truncates (C6).'),
      narrow(300, '**Under 320 px** the chip is the permission alone; the controls wrap only when they no longer fit.'),
    ],
  },
  ...activity,
];
