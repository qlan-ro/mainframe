// Sidebar: archiving a session that has a worktree, and what the daemon kept.
import type { Locator, Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { escape } from '../../seed.mts';
import type { CaptureState } from '../../types.mts';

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
