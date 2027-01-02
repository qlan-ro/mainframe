import { daemonFetch } from '../../../../../packages/e2e/fixtures/daemon.js';
import { openProjectPage } from '../../../../../packages/e2e/helpers/tauri/pages.js';
import { unfoldProject } from '../../../../../packages/e2e/helpers/tauri/projects.js';
import { useMockByDefault } from '../../../../../packages/e2e/helpers/tauri/setup.js';
import { seedTask } from '../../../../../packages/e2e/helpers/tauri/todos.js';
import { escape, parkPointer, seedLinkedProject, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import type { CaptureArea, CaptureContext } from '../../types.mts';

async function seed({ page, vars }: CaptureContext) {
  await useMockByDefault();
  const { atlas, ledger } = await seedWorkbench(page, { 'AGENTS.md': 'Run the checkout tests before committing.' });
  Object.assign(vars, { atlas, ledger });
}

async function seedWithTasks(ctx: CaptureContext) {
  await seed(ctx);
  for (const title of ['Trim the bundle below 300 kB', 'Fix the login redirect', 'Write the upgrade guide'])
    await seedTask(ctx.vars.atlas!, title);
}

const botFace = (page: CaptureContext['page'], name: string) =>
  page.getByRole('group', { name: /^Bots of / }).getByRole('button', { name });

async function openSettings(page: CaptureContext['page'], tab: string) {
  await page.getByTestId('chat-header-project-settings').click();
  await page.getByTestId('project-settings-' + tab).click();
  await parkPointer(page);
}

export function addProjectPage(area: CaptureArea) {
  area.boards.push({
    file: 'Projects-Page',
    title: 'A project’s page',
    subtitle: 'A project’s overview beside its chat, its settings, and how a project is made.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Page',
    before: stubUsage,
    seed: seedWithTasks,
    states: [
      {
        id: 'overview',
        caption:
          '**Overview and chat.** What needs you and the open tasks stand beside your private chat with the coordinator.',
        setup: async ({ page, vars }) => {
          await openProjectPage(page, vars.atlas!);
          await page.getByTestId('project-tasks').waitFor();
          await parkPointer(page);
        },
      },
      {
        id: 'settings',
        caption: '**Project settings.** Instructions, notes and folders of a project that isn’t shared.',
        setup: async ({ page }) => {
          await openSettings(page, 'general');
          await page.getByTestId('project-rule-AGENTS.md').scrollIntoViewIfNeeded();
        },
      },
      {
        id: 'create',
        caption: '**New project.** Name the project or use a folder’s name. The form says where sessions start.',
        setup: async ({ page }) => {
          await page.getByTestId('project-settings-back').click();
          await page.getByTestId('project-add').click();
          await page.getByTestId('project-name').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'clone',
        caption: '**Clone a repository.** Check the project name and destination before cloning.',
        setup: async ({ page }) => {
          await page.getByTestId('project-clone').click();
          await page.getByTestId('project-clone-url').fill('https://example.test/atlas/checkout.git');
          await parkPointer(page);
        },
      },
      {
        id: 'folders',
        caption: '**Add folders.** Choose the folders to link to this project.',
        setup: async ({ page }) => {
          await page.getByTestId('project-clone').click();
          await stub(page, /\/api\/filesystem\/browse\?/, {
            path: '/studio',
            entries: ['checkout', 'checkout-tests', 'invoices'].map((name) => ({
              name,
              path: '/studio/' + name,
              type: 'directory',
            })),
          });
          await page.getByTestId('project-folder-add').click();
          await page.getByTestId('directory-picker').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'multiple-folders',
        caption: '**Link folders.** Filter by name and select both the app and its tests.',
        setup: async ({ page }) => {
          const browse = page.getByTestId('directory-picker-browse');
          if (await browse.isVisible()) await browse.click();
          await page.getByTestId('directory-picker-search').fill('checkout');
          for (const name of ['checkout', 'checkout-tests'])
            await page.getByTestId('directory-picker-row-/studio/' + name).click();
          await parkPointer(page);
        },
      },
    ],
  });
  area.groups.push({
    board: 'Projects-Page',
    before: stubUsage,
    seed: async ({ page }) => {
      await useMockByDefault();
      const { id, addTests } = await seedLinkedProject(page);
      await openProjectPage(page, id);
      await openSettings(page, 'general');
      await page.getByTestId('project-folder-remove-0').waitFor();
      await addTests();
    },
    states: [
      {
        id: 'folders-changed',
        caption: '**Folders changed elsewhere.** Review the new list before trying to detach a folder again.',
        setup: async ({ page }) => {
          await page.getByTestId('project-folder-remove-0').click();
          await page.getByTestId('project-folder-remove-1').waitFor();
          await parkPointer(page);
        },
      },
    ],
  });
}

/** Where the overview and the chat don't fit side by side. */
export function addNarrowPage(area: CaptureArea) {
  const viewport = { width: 1000, height: 720 };
  area.groups.push({
    board: 'Projects-Page',
    viewport,
    before: stubUsage,
    seed: async (ctx) => {
      const { page, vars } = ctx;
      await page.setViewportSize({ width: 1440, height: 900 });
      await seedWithTasks(ctx);
      await openProjectPage(page, vars.atlas!);
      await page.setViewportSize(viewport);
      await page.getByTestId('page-overview-toggle').waitFor();
      await parkPointer(page);
    },
    states: [
      { id: 'narrow', caption: '**Narrow window.** The chat keeps the page. Overview has a button.' },
      {
        id: 'narrow-overview',
        caption: '**Overview over the chat.** The button slides it in. Esc, or a press outside, sends it away.',
        setup: async ({ page }) => {
          await page.getByTestId('page-overview-toggle').click();
          await page.getByTestId('project-tasks').waitFor();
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
    subtitle:
      'From the project’s menu to a new bot, its face in the sidebar, its chat, and the coordinator’s settings.',
    width: 3072,
  });
  area.groups.push({
    board: 'Projects-Bots',
    before: stubUsage,
    seed,
    states: [
      {
        id: 'new',
        caption: '**New bot.** It asks for a name and instructions, and only you can see it.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('project-home-' + vars.atlas).hover();
          await page.getByTestId('project-more-' + vars.atlas).click();
          await page.getByTestId('project-new-bot-' + vars.atlas).click();
          await page.getByTestId('bot-name').fill('Librarian');
          await page.getByTestId('bot-instructions').fill('Answer from the docs, and link the page.');
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'faces',
        caption: '**A project’s bots.** Their faces stand in one row under its name.',
        setup: async ({ page, vars }) => {
          await page.getByTestId('bot-create').click();
          await unfoldProject(page, vars.atlas!);
          await botFace(page, 'Librarian').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'conversation',
        caption: '**A bot’s chat.** One per person, and private.',
        setup: async ({ page }) => {
          await botFace(page, 'Librarian').click();
          await page.getByRole('region', { name: 'Chat with Librarian' }).waitFor();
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
      {
        id: 'private-conflict',
        caption: '**My instructions.** Compare a newer save with your edit before replacing it.',
        setup: async ({ page, vars }) => {
          await page
            .getByTestId('project-settings-page')
            .getByTestId(/^bot-row-.*-open$/)
            .first()
            .click();
          await page.getByTestId('my-instructions-edit').click();
          await page.getByTestId('my-instructions-input').fill('Start with the plan.');
          const bots = `/api/projects/${vars.atlas}/bots`;
          const { data } = await (await daemonFetch(bots)).json();
          const saved = await daemonFetch(bots + '/instructions', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              revision: data.revision,
              projectInstructions: data.projectInstructions,
              myInstructions: 'List the risks first.',
            }),
          });
          if (!saved.ok) throw new Error('Could not save the second edit to My instructions.');
          await page.getByTestId('my-instructions-save').click();
          await page.getByRole('dialog').getByText('Keep editing mine').waitFor();
          await parkPointer(page);
        },
      },
    ],
  });
}
