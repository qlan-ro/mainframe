import { choosePageTab, openProjectPage } from '../../../../../packages/e2e/helpers/tauri/pages.js';
import { useMockByDefault } from '../../../../../packages/e2e/helpers/tauri/setup.js';
import { seedTask } from '../../../../../packages/e2e/helpers/tauri/todos.js';
import { escape, parkPointer, seedWorkbench, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext } from '../../types.mts';

async function seed({ page, vars }: CaptureContext) {
  await useMockByDefault();
  const { atlas, ledger } = await seedWorkbench(page);
  Object.assign(vars, { atlas, ledger });
}

async function openSettings(page: CaptureContext['page'], tab: string) {
  await page.getByTestId('chat-header-project-settings').click();
  await page.getByTestId('project-settings-' + tab).click();
  await parkPointer(page);
}

export function addProjectPage(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-Page',
    title: 'A project’s page',
    subtitle: 'Overview and Chat for one project, its settings, and how a project is made.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Page',
    before: stubUsage,
    seed: async (ctx) => {
      await seed(ctx);
      for (const title of ['Trim the bundle below 300 kB', 'Fix the login redirect', 'Write the upgrade guide'])
        await seedTask(ctx.vars.atlas!, title);
    },
    states: [
      {
        id: 'overview',
        caption: '**Overview.** What needs you, open tasks, artifacts and recent activity.',
        setup: async ({ page, vars }) => {
          await openProjectPage(page, vars.atlas!);
          await choosePageTab(page, 'overview');
          await page.getByTestId('project-tasks').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'chat',
        caption: '**Chat.** Your private conversation with the project’s coordinator.',
        setup: async ({ page }) => {
          await choosePageTab(page, 'chat');
          await parkPointer(page);
        },
      },
      {
        id: 'settings',
        caption: '**Project settings.** Instructions, notes and folders of a project that isn’t shared.',
        setup: ({ page }) => openSettings(page, 'general'),
      },
      {
        id: 'create',
        caption: '**New project.** A name is enough.',
        setup: async ({ page }) => {
          await page.getByTestId('project-settings-back').click();
          await page.getByTestId('project-add').click();
          await page.getByTestId('project-name').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'folders',
        caption: '**Add folders.** Choose the folders to link to this project.',
        setup: async ({ page }) => {
          await page.getByTestId('project-folder-add').click();
          await page.getByTestId('directory-picker').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  });
}

export function addBots(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-Bots',
    title: 'Bots',
    subtitle: 'From the list in the sidebar to a new bot, its conversation, and the coordinator’s settings.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Bots',
    before: stubUsage,
    seed,
    states: [
      {
        id: 'new',
        caption: '**New bot.** It starts private, and Create waits for a name.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('project-home-' + vars.atlas).hover();
          await page.getByTestId('project-bots-' + vars.atlas).click();
          await page.getByTestId('project-new-bot-' + vars.atlas).click();
          await page.getByTestId('bot-name').fill('Librarian');
          await page.getByTestId('bot-instructions').fill('Answer from the docs, and link the page.');
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'list',
        caption: '**A project’s bots.** The list opens over the sidebar.',
        setup: async ({ page }) => {
          await page.getByTestId('bot-create').click();
          await page.getByTestId('project-bots').getByText('Librarian').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'conversation',
        caption: '**A bot’s conversation.** One per person, and private.',
        setup: async ({ page }) => {
          await page.getByTestId('project-bots').getByText('Librarian').click();
          await page.getByRole('region', { name: 'Conversation with Librarian' }).waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'settings',
        caption: '**Project settings, Bots.** Who can use each one, and how the coordinator works with you.',
        setup: async ({ page, vars }) => {
          await escape(page);
          await openProjectPage(page, vars.atlas!);
          await openSettings(page, 'bots');
          await page.getByTestId('project-settings-page').getByText('Librarian').waitFor();
        },
      },
    ],
  });
}
