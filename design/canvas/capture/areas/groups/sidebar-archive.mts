// Sidebar: archiving a session that has a worktree, and what the daemon kept.
import type { Locator, Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { addStaticState } from '../../static-states.mts';
import { escape, reload } from '../../seed.mts';
import type { CaptureArea, CaptureState } from '../../types.mts';

/** The last states of a group: the second archives the row. */
export function archiveStates(row: (page: Page, title: string) => Locator): CaptureState[] {
  return [
    {
      id: 'archive-worktree',
      caption: '**Archive with a worktree.** Deleting it too keeps a worktree that still holds work.',
      wait: 400,
      setup: async ({ page }) => {
        await escape(page);
        await row(page, 'Show refunds in the statement').click({ button: 'right' });
        await page.getByTestId('sessions-ctx-archive').click();
        await page.getByTestId('sessions-archive-confirm-dialog').waitFor();
      },
    },
    {
      id: 'archive-worktree-kept',
      caption: '**Worktree kept.** The daemon says why it kept the worktree.',
      wait: 600,
      setup: async ({ page }) => {
        await page.route(/\/api\/chats\/[^/]+\/archive/, (route) =>
          route.request().method() === 'POST'
            ? route.fulfill({
                json: { success: true, data: { worktree: 'uncommitted_changes' } },
                headers: { 'access-control-allow-origin': '*' },
              })
            : route.fallback(),
        );
        await page.getByTestId('sessions-archive-delete-worktree').click();
        await page.getByText('Worktree kept').waitFor();
      },
    },
  ];
}

export function addHistoryBoard(area: CaptureArea) {
  addStaticState(area, 'Shell-SidebarHistory', 'A project with a long history', async ({ page, vars }) => {
    await page.route(/\/api\/chats(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await fetchRoute(route);
      const body = await response.json();
      const other = body.data.find((chat: { projectId: string }) => chat.projectId === vars.ledger);
      while (other && body.data.length < 100) {
        const n = body.data.length;
        body.data.push({ ...other, id: 'report-' + n, title: 'Reconcile invoice ' + n });
      }
      await route.fulfill({ response, json: body });
    });
    await reload(page);
    await page.getByTestId('sessions-row').filter({ hasText: 'Reconcile invoice 12' }).waitFor();
    await page.getByTestId('sidebar-scroll').evaluate((el) => el.scrollTo({ top: 900 }));
  });
}
