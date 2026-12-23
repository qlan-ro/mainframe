import { openView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { addSettingsFlow } from './groups/navigation.mts';
import { addDialogs } from './groups/settings-dialogs.mts';
import { addStaticState } from '../static-states.mts';
import { fail, openSession, parkPointer, seedWorkbench, stubUsage } from '../seed.mts';
import { addCredentials, addVoice, addWorkers } from './groups/settings-worker.mts';
import type { CaptureArea } from '../types.mts';

const area: CaptureArea = {
  boards: [
    { file: 'Settings-Palette', title: 'Search palette', width: 3100 },
    {
      file: 'Settings-Chat',
      title: 'Settings — Chat',
      subtitle: 'Composer and transcript preferences.',
      width: 2400,
    },
    {
      file: 'Settings-Errors',
      title: 'Settings — field focus and errors',
      subtitle: 'A focused field, and a setting that could not be saved.',
      width: 2400,
    },
    {
      file: 'Settings-General-Links',
      title: 'Settings — links and finished work',
      subtitle: 'Where a link in a reply opens (T1d), and whether finished work folds (T1b).',
      width: 2400,
    },
  ],
  groups: [
    {
      board: 'Settings-Chat',
      before: stubUsage,
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await openView(page, 'settings');
        await page.getByTestId('settings-nav-chat').click();
        await page.getByTestId('settings-pane-chat').waitFor();
        await parkPointer(page);
      },
      states: [
        {
          id: 'queue',
          caption:
            '**Grouped steps by default.** Show steps while a turn runs is off. Enter queues a message and ⌥↵ steers.',
          crop: [0, 48, 1440, 484],
        },
        {
          id: 'steer',
          caption:
            '**Separate steps (opt-in).** Turn on “Show steps while a turn runs” to see each call in the plain list. Steer sends input to the running turn.',
          crop: [0, 48, 1440, 484],
          setup: async ({ page }) => {
            await page.getByTestId('settings-chat-enter-running-steer').click();
            await page.getByTestId('settings-chat-show-running-steps').click();
            await parkPointer(page);
          },
        },
        {
          id: 'chips',
          caption:
            '**Mentions and commands as chips** (preview, off by default). Chips leave the sent text unchanged. The transcript uses shadcn Message Scroller.',
          crop: [0, 48, 1440, 484],
          setup: async ({ page }) => {
            await page.getByTestId('settings-chat-show-running-steps').click();
            await page.getByTestId('settings-chat-scroller-shadcn').click();
            await page.getByTestId('settings-chat-chip-composer').click();
            await parkPointer(page);
          },
        },
      ],
    },
    {
      board: 'Settings-Errors',
      before: async (page) => {
        await stubUsage(page);
        await fail(page, /\/api\/settings\/general$/, 'The daemon could not write its settings.', 'PUT');
      },
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await openView(page, 'settings');
        await page.getByTestId('settings-pane-general').waitFor();
      },
      states: [
        {
          id: 'field-focus',
          caption: '**Field focus (C3).** The line sits on the field’s own edge, solid, with no halo.',
          crop: [317, 48, 1123, 560],
          setup: async ({ page }) => {
            await page.getByTestId('settings-worktree-dir-input').fill('.agent-worktrees');
          },
        },
        {
          id: 'save-error',
          caption: '**Not saved.** The reason is muted rose (`fail`, S6).',
          crop: [317, 48, 1123, 560],
          setup: async ({ page }) => {
            await page.getByTestId('settings-worktree-dir-save').click();
            await page.getByText('could not write').waitFor();
            await parkPointer(page);
          },
        },
      ],
    },
    {
      board: 'Settings-General-Links',
      before: stubUsage,
      seed: async ({ page }) => {
        await seedWorkbench(page);
        await openView(page, 'settings');
        await page.getByTestId('settings-pane-general').waitFor();
        await parkPointer(page);
      },
      states: [
        {
          id: 'defaults',
          caption: '**Defaults.** Links open in the workspace; finished work folds.',
          crop: [317, 48, 1123, 560],
        },
        {
          id: 'browser',
          caption: '**In the browser.** Every link of a reply opens in the system’s default browser.',
          crop: [317, 48, 1123, 560],
          setup: async ({ page }) => {
            await page.getByTestId('settings-links-open-in-browser').click();
            await parkPointer(page);
          },
        },
      ],
    },
  ],
};

for (const [file, title, pane] of [
  ['Settings-Surface', 'Settings', 'general'],
  ['Settings-Controls', 'Settings controls', 'general'],
  ['Settings-Panes', 'Settings panes', 'providers'],
  ['Settings-RequestToasts', 'Settings — notifications', 'notifications'],
]) {
  addStaticState(area, file, title, async ({ page }) => {
    await openView(page, 'settings');
    if (pane !== 'general') await page.getByTestId('settings-nav-' + pane).click();
    await page.getByTestId('settings-pane-' + pane).waitFor();
  });
}

addStaticState(area, 'Settings-SetupAdvisor', 'Setup Advisor', async ({ page }) => {
  await openView(page, 'advisor');
});

area.groups.push({
  board: 'Settings-Palette',
  before: stubUsage,
  seed: async ({ page }) => {
    const { chats } = await seedWorkbench(page);
    await openSession(page, chats.at(-1)!);
    await page.getByTestId('main-toolbar-search').click();
    await page.getByTestId('search-palette-input').waitFor();
    await parkPointer(page);
  },
  states: [
    { id: 'window', caption: '**Search.** Type a name to find sessions and project files.' },
    {
      id: 'open-file',
      caption: '**Commands.** Type `>open file` to browse the connected machine.',
      setup: async ({ page }) => {
        await page.getByTestId('search-palette-input').fill('>open file');
        await page.getByTestId('search-palette-command-row-open-file').waitFor();
      },
    },
  ],
});

area.boards.push({ file: 'Settings-History', title: 'Clean up history', width: 3100 });
area.groups.push({
  board: 'Settings-History',
  before: stubUsage,
  seed: async ({ page }) => {
    await seedWorkbench(page);
    await page.route('**/api/cleanup/preview', (route) =>
      route.fulfill({
        json: { success: true, data: { preview: 'example', chats: 8, archived: 8, delegated: 0, runs: 0, todos: 0 } },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await openView(page, 'settings');
    await page.getByTestId('cleanup-preview').scrollIntoViewIfNeeded();
    await parkPointer(page);
  },
  states: [
    { id: 'filters', caption: 'Choose which records to review and how old they must be.' },
    {
      id: 'preview',
      caption: 'Review the count across all projects before deleting anything.',
      setup: async ({ page }) => {
        await page.getByTestId('cleanup-preview').click();
        await page.getByTestId('cleanup-confirm').waitFor();
        await parkPointer(page);
      },
    },
  ],
});

addDialogs(area);
addSettingsFlow(area);
addWorkers(area);
addCredentials(area);
addVoice(area);

export default area;
