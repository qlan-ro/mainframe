import { execFileSync } from 'node:child_process';
import { openChats } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { openViewMenu } from '../../../../../packages/e2e/helpers/tauri/projects.js';
import { workspace } from '../../../../../packages/e2e/helpers/tauri/page-objects.js';
import { fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import path from 'node:path';
import { WORK_DIR } from '../../isolation.mts';
import {
  escape,
  openSession,
  openWorkspaceFiles,
  parkPointer,
  seedWorkbench,
  stub,
  stubUsage,
  WORKSPACE_FILES,
} from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';

type Page = CaptureContext['page'];
const click = (p: Page, id: string) => p.getByTestId(id).click();
const sessionMenu = async (p: Page, action: string) => {
  await openViewMenu(p);
  await click(p, 'sessions-more-' + action);
};

/** The folder picker opens over New project, and each closes with an Escape of its own. */
async function pickFolder(p: Page) {
  await click(p, 'project-add');
  await click(p, 'project-folder-add');
}
async function closePicker(p: Page) {
  await p.keyboard.press('Escape');
  await p.getByTestId('directory-picker').waitFor({ state: 'detached' });
  await escape(p);
}

function dialog(
  id: string,
  caption: string,
  ready: string,
  show: (page: Page, ctx: CaptureContext) => Promise<void>,
): CaptureState {
  return {
    id,
    caption,
    wait: 650,
    setup: async (ctx) => {
      await show(ctx.page, ctx);
      await ctx.page.getByTestId(ready).waitFor();
      await parkPointer(ctx.page);
    },
  };
}

async function seed({ page, vars }: CaptureContext) {
  const { atlas, ledger, chats } = await seedWorkbench(page, WORKSPACE_FILES);
  Object.assign(vars, { atlas, ledger });
  await openSession(page, chats.at(-1)!);
}

function branch(action: 'delete' | 'rename') {
  return async (p: Page) => {
    if (action === 'rename') {
      await p.keyboard.press('Escape');
      await p.getByTestId('git-confirm-dialog').waitFor({ state: 'detached' });
    }
    await escape(p);
    await click(p, 'composer-branch');
    await click(p, 'git-branch-actions-release');
    await click(p, 'git-submenu-' + action);
  };
}

const dialogs: CaptureState[] = [
  dialog('dlg-project-remove', 'Remove a project', 'sessions-remove-project-dialog', async (p, { vars }) => {
    await p.getByTestId('project-home-' + vars.ledger).click({ button: 'right' });
    await click(p, 'project-remove-' + vars.ledger);
  }),
  dialog('dlg-destructive-confirm', 'Confirm branch deletion', 'git-confirm-dialog', branch('delete')),
  dialog('dlg-rename-branch', 'Rename a branch', 'git-rename-view', branch('rename')),
  dialog('dlg-new-branch', 'Create a branch', 'git-new-branch-dialog', async (p) => {
    await escape(p);
    await click(p, 'composer-branch');
    await click(p, 'git-new-branch');
  }),
  dialog('dlg-archive-worktree', 'Archive a session with a worktree', 'sessions-archive-confirm-dialog', async (p) => {
    await escape(p);
    await p.getByTestId('sessions-row').filter({ hasText: 'Trim the bundle' }).click({ button: 'right' });
    await click(p, 'sessions-ctx-archive');
  }),
  dialog('dlg-archived', 'Archived sessions', 'search-palette', async (p) => {
    await escape(p);
    await sessionMenu(p, 'archived');
  }),
  dialog('dlg-import-project', 'Import a session', 'sessions-import-dialog', async (p) => {
    await escape(p);
    await sessionMenu(p, 'import');
  }),
  dialog('dlg-directory-picker', 'Pick a directory', 'directory-picker', async (p) => {
    await escape(p);
    await stub(p, /\/api\/filesystem\/browse\?/, {
      path: '/studio',
      entries: [{ name: 'Code', path: '/studio/Code', type: 'directory' }],
    });
    await pickFolder(p);
  }),
  dialog('dlg-file-picker', 'Find a file', 'file-picker-input', async (p) => {
    await closePicker(p);
    await click(p, 'surface-rail-workspace');
    await p.getByTestId('workspace-empty-state').waitFor();
    await workspace(p).openFilePicker();
  }),
];

const more: CaptureState[] = [
  dialog('dlg-shortcuts', 'Keyboard shortcuts', 'shortcuts-cheat-sheet', async (p) => p.keyboard.press('Meta+Slash')),
  dialog('dlg-daemon-switcher', 'Account and workers', 'settings-pane-account', async (p) => {
    await escape(p);
    await click(p, 'sidebar-account');
    await click(p, 'account-settings');
  }),
  dialog('dlg-add-remote', 'Add a remote worker', 'daemon-add-url', (p) => click(p, 'worker-add')),
  dialog('dlg-import-empty', 'No sessions to import', 'sessions-import-back', async (p, { vars }) => {
    await escape(p);
    await openChats(p);
    await sessionMenu(p, 'import');
    await click(p, 'sessions-import-project-' + vars.atlas);
  }),
  ...['empty', 'loading', 'error'].map((state) =>
    dialog('dlg-directory-' + state, 'Directory picker · ' + state, 'directory-picker-' + state, async (p) => {
      if (state !== 'empty') await closePicker(p);
      else await escape(p);
      await p.route(/\/api\/filesystem\/browse\?/, async (route) => {
        if (state === 'loading') return;
        if (state === 'error')
          return route.fulfill({ status: 500, json: { success: false, error: 'Directory unavailable' } });
        await route.fulfill({ json: { success: true, data: { path: '/studio', entries: [] } } });
      });
      await pickFolder(p);
      const browse = p.getByTestId('directory-picker-browse');
      await browse
        .or(p.getByTestId('directory-picker-' + state))
        .first()
        .waitFor();
      if (await browse.isVisible()) await browse.click();
    }),
  ),
  dialog('dlg-find-idle', 'Find in a file', 'find-in-path', async (p) => {
    await closePicker(p);
    await openWorkspaceFiles(p, ['quota.rs']);
    await click(p, 'workspace-files-open');
    await p.getByTestId('file-tree-row-quota.rs').click({ button: 'right' });
    await click(p, 'file-tree-find-in-file');
  }),
  dialog('dlg-find-results', 'Matching lines', 'find-in-path', async (p) => {
    await p.getByTestId('find-in-path-input').fill('percent');
    await p.locator('[data-testid^="find-in-path-result-"]').first().waitFor();
  }),
];

export function addDialogs(area: CaptureArea) {
  area.boards.push(
    { file: 'Settings-Dialogs', title: 'Settings — branches, sessions and pickers', width: 4528 },
    { file: 'Settings-DialogsMore', title: 'Settings — search, shortcuts and workers', width: 4528 },
  );
  area.groups.push(
    {
      board: 'Settings-Dialogs',
      before: async (page) => {
        await stubUsage(page);
        await page.route(/\/api\/chats(\?.*)?$/, async (route) => {
          if (route.request().method() !== 'GET') return route.fallback();
          const response = await fetchRoute(route);
          const body = await response.json();
          for (const row of body.data)
            if (row.title?.startsWith('Trim the bundle')) row.worktreePath = '/studio/Code/.worktrees/bundle';
          await route.fulfill({ response, json: body });
        });
      },
      seed: async (ctx) => {
        await seed(ctx);
        await ctx.page.reload();
        await ctx.page.getByTestId('composer-branch').waitFor();
        execFileSync('git', ['branch', 'release'], { cwd: path.join(WORK_DIR, 'projects', 'atlas-web') });
      },
      states: dialogs,
    },
    { board: 'Settings-DialogsMore', before: stubUsage, seed, states: more },
  );
}
