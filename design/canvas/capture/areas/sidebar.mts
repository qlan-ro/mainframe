import { openView, type SidebarView } from '../../../../packages/e2e/helpers/tauri/navigation.js';
import { openViewMenu, showOnlyProject } from '../../../../packages/e2e/helpers/tauri/projects.js';
import { escape, parkPointer, stubUsage } from '../seed.mts';
import type { CaptureArea, CaptureState } from '../types.mts';
import { addHistoryBoard } from './groups/sidebar-archive.mts';
import { editing, menus } from './groups/sidebar-menus.mts';
import { rows } from './groups/sidebar-rows.mts';
import { list, PANEL } from './groups/sidebar-seed.mts';

function shows(id: 'running' | 'needs-you', caption: string): CaptureState {
  return {
    id,
    caption,
    crop: PANEL,
    setup: async ({ page }) => {
      await openViewMenu(page);
      if (id === 'needs-you') await page.getByTestId('sessions-tag-filter-clear').click();
      await page.getByTestId('sessions-status-filter-' + id).click();
      await escape(page);
    },
  };
}

function view(id: SidebarView, caption: string): CaptureState {
  return {
    id: `view-${id}`,
    caption,
    crop: PANEL,
    wait: 800,
    setup: async ({ page }) => {
      await escape(page);
      await openView(page, id);
      await parkPointer(page);
    },
  };
}

const area: CaptureArea = {
  boards: [
    {
      file: 'Shell-SidebarViews',
      title: 'Shell — sidebar views',
      subtitle: 'What the sidebar shows, view by view.',
      width: 2400,
    },
    {
      file: 'Shell-SidebarRows',
      title: 'Shell — session rows and project names',
      subtitle: 'Sessions sit under their project: a title and one trailing value (L1, L3).',
      width: 1600,
    },
    {
      file: 'Shell-SidebarStates',
      title: 'Shell — session list states',
      subtitle: 'The whole panel, as the list filters, scrolls and empties.',
      width: 2400,
    },
    {
      file: 'Shell-SidebarMenus',
      title: 'Shell — sidebar menus and hover cards',
      subtitle: 'One View menu says what the sidebar lists. What a row leaves out is in its hover card (L2).',
      width: 2400,
    },
    {
      file: 'Shell-SidebarErrors',
      title: 'Shell — sidebar: editing and errors',
      subtitle: 'Renaming a session in place, and a tag name that is not allowed.',
      width: 1500,
    },
  ],
  groups: [
    rows,
    {
      board: 'Shell-SidebarStates',
      before: stubUsage,
      seed: list,
      states: [
        {
          id: 'list',
          caption: '**The list.** Each project’s sessions, pinned first, then those without a project.',
          crop: PANEL,
        },
        { id: 'list-dark', caption: '**Dark.**', crop: PANEL, theme: 'dark' },
        shows('running', '**Show: Running.**'),
        shows('needs-you', '**Show: Needs you.**'),
        {
          id: 'no-match',
          caption: '**Nothing matches** the filters.',
          crop: PANEL,
          setup: async ({ page }) => {
            await openViewMenu(page);
            await page.getByTestId('sessions-tag-filter-urgent').click();
            await escape(page);
          },
        },
        {
          id: 'folded',
          caption: '**Folded.** A project still lists its pinned session and the ones that run, wait or are unread.',
          crop: PANEL,
          setup: async ({ page, vars }) => {
            await openViewMenu(page);
            await page.getByTestId('sessions-tag-filter-clear').click();
            await escape(page);
            for (const id of [vars['atlas'], vars['ledger']])
              await page.getByTestId(`project-fold-${id}`).press('Enter');
            await parkPointer(page);
          },
        },
      ],
    },
    {
      board: 'Shell-SidebarStates',
      viewport: { width: 1440, height: 560 },
      before: stubUsage,
      seed: list,
      states: [
        {
          id: 'scrolled',
          caption: '**Scrolled.** The project’s name stays parked over its sessions.',
          crop: [0, 48, 316, 512],
          setup: async ({ page }) => page.getByTestId('sidebar-scroll').evaluate((el) => el.scrollTo({ top: 150 })),
          wait: 900,
        },
      ],
    },
    menus,
    {
      board: 'Shell-SidebarViews',
      before: stubUsage,
      seed: list,
      states: [
        { id: 'sessions', caption: '**Projects.**', crop: PANEL },
        {
          id: 'scoped',
          caption: '**One project shown.** The count beside Projects says so.',
          crop: PANEL,
          wait: 1_200,
          setup: async ({ page, vars }) => {
            await showOnlyProject(page, vars['atlas']!);
            await parkPointer(page);
          },
        },
        view('tasks', '**Tasks.**'),
        view('automations', '**Automations.**'),
        view('advisor', '**Setup Advisor.**'),
        view('settings', '**Settings.**'),
      ],
    },
    {
      board: 'Shell-SidebarViews',
      before: stubUsage,
      states: [{ id: 'empty', caption: '**No project yet.**', crop: PANEL, wait: 1_000 }],
    },
    editing,
  ],
};

addHistoryBoard(area);
export default area;
