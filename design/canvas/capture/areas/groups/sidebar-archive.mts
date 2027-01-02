// Sidebar: archiving a session that has a worktree, and what the daemon kept.
import type { Locator, Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { fetchRoute } from '../../../../../packages/e2e/fixtures/daemon.js';
import { openChats, openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import { CAPTURE_TIME } from '../../determinism.mts';
import { settled } from '../../settled.mts';
import { addStaticState } from '../../static-states.mts';
import { escape, reload, stub } from '../../seed.mts';
import type { CaptureArea, CaptureState } from '../../types.mts';

/** Nothing in the worktree would be lost, so archiving offers to delete it. */
export function stubArchiveCheck(page: Page, path: string) {
  return stub(page, /\/api\/chats\/[^/]+\/archive-check$/, {
    path,
    reason: null,
    keepBranch: false,
    base: 'main',
    unmerged: [],
    unmergedCount: 0,
    helpers: 0,
    linkedFiles: [],
    changedCopies: [],
  });
}

export function archiveStates(row: (page: Page, title: string) => Locator): CaptureState[] {
  return [
    {
      id: 'archive-undo',
      caption: '**Session archived.** Undo restores the row.',
      setup: async ({ page }) => {
        await escape(page);
        await row(page, 'Document the webhook retries').click({ button: 'right' });
        await page.getByTestId('sessions-ctx-archive').click();
        await page.getByText('Session archived', { exact: true }).waitFor();
      },
    },
    {
      id: 'archive-worktree',
      caption: '**Archive a session.** The question beside the row offers to delete the clean worktree.',
      wait: 400,
      setup: async ({ page }) => {
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await stubArchiveCheck(page, '/studio/ledger-api/.worktrees/refunds');
        await row(page, 'Show refunds in the statement').click({ button: 'right' });
        await page.getByTestId('sessions-ctx-archive').click();
        await page.getByTestId('sessions-archive-delete-check').waitFor();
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
        await page.getByTestId('sessions-archive-delete-check').click();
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
        const updatedAt = new Date(CAPTURE_TIME - 5 * 60_000 - n * 1_000).toISOString();
        body.data.push({ ...other, id: 'report-' + n, title: 'Reconcile invoice ' + n, updatedAt });
      }
      await route.fulfill({ response, json: body });
    });
    await reload(page);
    const invoice = (n: number) => page.getByTestId('sessions-row').filter({ hasText: 'Reconcile invoice ' + n });
    await invoice(12).waitFor();
    // Remount the list with all 100 sessions so it cannot retain gaps measured for the six saved rows.
    await openView(page, 'tasks');
    await openChats(page);
    await invoice(12).waitFor();
    await settled(page);
    await page.getByTestId('sidebar-scroll').evaluate((el) => el.scrollTo({ top: 900 }));
    await invoice(35).waitFor();
  });
}
