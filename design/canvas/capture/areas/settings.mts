import { openView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { addSettingsFlow, worktreesRead } from './groups/navigation.mts';
import { addDialogs } from './groups/settings-dialogs.mts';
import { addStaticState } from '../static-states.mts';
import { fail, openSession, parkPointer, seedWorkbench, stubUsage } from '../seed.mts';
import { addCredentials, addVoice, addWorkers } from './groups/settings-worker.mts';
import { addSecondMac } from '../components/boards.mts';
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
      subtitle: 'Where links open and when the agent’s steps appear.',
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
          caption: '**Chat defaults.** Enter queues a message. Click a turn to see its steps.',
        },
        {
          id: 'steer',
          caption: '**While running.** Enter sends immediately. Steps fold when the turn ends.',
          setup: async ({ page }) => {
            await page.getByTestId('settings-chat-enter-running-group').click();
            await page.getByTestId('settings-chat-enter-running-steer').click();
            await page.getByTestId('settings-chat-steps-group').click();
            await page.getByTestId('settings-chat-steps-running').click();
            await parkPointer(page);
          },
        },
        {
          id: 'chips',
          caption: '**Previews.** Mentions and commands appear as chips. New chat scrolling is on.',
          setup: async ({ page }) => {
            await page.getByTestId('settings-chat-scroller').click();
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
        await page.getByTestId('settings-nav-history').click();
        await worktreesRead(page);
      },
      states: [
        {
          id: 'field-focus',
          caption: '**Field focus (C3).** The line sits on the field’s own edge, solid, with no halo.',
          setup: async ({ page }) => {
            await page.getByTestId('settings-worktree-dir-input').fill('.agent-worktrees');
          },
        },
        {
          id: 'save-error',
          caption: '**Not saved.** The reason is muted rose (`fail`, S6).',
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
        await page.getByTestId('settings-nav-chat').click();
        await page.getByTestId('settings-pane-chat').waitFor();
        await parkPointer(page);
      },
      states: [
        {
          id: 'defaults',
          caption: '**Defaults.** Links open in the workspace; finished work folds.',
        },
        {
          id: 'browser',
          caption: '**In the browser.** Every link of a reply opens in the system’s default browser.',
          setup: async ({ page }) => {
            await page.getByTestId('settings-links-open-in-group').click();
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
    { id: 'window', caption: '**Search.** Type a name to find a session, project, bot, file or command.' },
    {
      id: 'open-file',
      caption: '**Commands.** Search for Open file by name.',
      setup: async ({ page }) => {
        await page.getByTestId('search-palette-input').fill('open file');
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
    await page.route('**/api/cleanup/preview', (route) => {
      const scope = route.request().postDataJSON()?.scope;
      const archived = scope === 'archived' ? 8 : 0;
      const [todos, attachments] = scope === 'todos' ? [3, 4] : [0, 0];
      return route.fulfill({
        json: {
          success: true,
          data: { preview: 'example', chats: archived, archived, delegated: 0, runs: 0, todos, attachments },
        },
        headers: { 'access-control-allow-origin': '*' },
      });
    });
    await openView(page, 'settings');
    await page.getByTestId('settings-nav-history').click();
    await worktreesRead(page);
    await page.getByTestId('cleanup-preview').click();
    await page.getByTestId('cleanup-archived').waitFor();
    await parkPointer(page);
  },
  states: [
    {
      id: 'daily',
      caption: 'Choose how long to keep each kind of history.',
      setup: async ({ page }) => page.getByTestId('cleanup-daily').click(),
    },
    {
      setup: async ({ page }) => {
        await page.getByTestId('cleanup-now').click();
        await page.getByTestId('cleanup-archived').waitFor();
      },
      id: 'filters',
      caption: 'Choose which records to review and how old they must be.',
    },
    {
      id: 'preview',
      caption: 'Review the count across all projects before deleting anything.',
      setup: async ({ page }) => {
        await page.getByTestId('cleanup-archived').click();
        await page.getByTestId('cleanup-todos').click();
        await page.getByText('This deletes', { exact: false }).waitFor();
        await parkPointer(page);
      },
    },
  ],
});

addDialogs(area);
addSettingsFlow(area);
addWorkers(area);
addCredentials(area);
addSecondMac(area);
addVoice(area);

export default area;
