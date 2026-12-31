import { openViewMenu } from '../../../../../packages/e2e/helpers/tauri/projects.js';
import { settled } from '../../settled.mts';
import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { escape, parkPointer, stubUsage } from '../../seed.mts';
import type { CaptureGroup, CaptureState, Crop } from '../../types.mts';
import { FORK, list, row, UNREAD } from './sidebar-seed.mts';

function rowState(id: string, caption: string, title: string, act?: (page: Page) => Promise<void>): CaptureState {
  return {
    id,
    caption,
    crop: async (page) => {
      const box = (await row(page, title).boundingBox())!;
      return [0, Math.floor(box.y), 316, Math.ceil(box.height)];
    },
    setup: async ({ page }) => {
      await escape(page);
      await act?.(page);
    },
  };
}

/** The first project's name, with the row under it. */
async function headerCrop(page: Page): Promise<Crop> {
  const box = (await page.locator('[data-project-head]').first().boundingBox())!;
  return [0, Math.floor(box.y), 316, 68];
}

export const rows: CaptureGroup = {
  board: 'Shell-SidebarRows',
  before: stubUsage,
  seed: list,
  states: [
    rowState('row-idle', '**Idle.** The time.', 'Fix the flaky checkout test'),
    rowState('row-selected', '**Selected.** A neutral fill.', 'Where is greeting defined?'),
    rowState(
      'row-hover',
      '**Hover.** Pin stands at the start of the row, and Archive takes the time’s place.',
      'Fix the flaky checkout test',
      async (page) => row(page, 'Fix the flaky checkout test').hover(),
    ),
    rowState(
      'row-running',
      '**Running**, or sub-agents still running after the turn: its title shimmers, no count.',
      'Review the statement totals',
    ),
    rowState('row-needs-you', '**Needs you.** A permission, question or plan waits.', 'Trim the bundle below'),
    rowState(
      'row-needs-you-running',
      '**Needs you outranks running.** A delegated task waits while the turn runs.',
      'Audit the transfer limits',
    ),
    rowState('row-unread', '**Unread response.** A blue dot takes the time’s place.', UNREAD),
    rowState('row-no-project', '**No project.** Listed under its own heading.', 'What does CORS preflight cache?'),
    rowState('row-fork', '**Fork.** Indented under its parent.', FORK[0]),
    rowState('row-focus', '**Keyboard focus.**', 'Fix the flaky checkout test', async (page) => {
      await row(page, 'Fix the flaky checkout test').locator('button').first().focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
    }),
    {
      id: 'header-rest',
      caption: '**Project name at rest.** Its mark and its name. A folded project also keeps its arrow.',
      crop: headerCrop,
      setup: async ({ page }) => escape(page),
    },
    {
      id: 'header-hover',
      caption: '**Hovered.** The fold arrow, Bots, New session and the ⋯ menu appear.',
      crop: headerCrop,
      setup: async ({ page }) => page.locator('[data-project-head]').first().hover(),
    },
    {
      id: 'header-focus',
      caption: '**Keyboard focus** shows them too.',
      crop: headerCrop,
      setup: async ({ page }) => {
        await parkPointer(page);
        await page.locator('[data-testid^="project-home-"]').first().focus();
        await page.keyboard.press('Tab');
      },
    },
    {
      id: 'header-filtered',
      caption: '**Filtered.** View turns blue, and every project is unfolded.',
      crop: async (page) => {
        const box = (await page.getByTestId('sidebar-view').boundingBox())!;
        return [0, Math.floor(box.y) - 4, 316, 104];
      },
      setup: async ({ page }) => {
        await escape(page);
        await openViewMenu(page);
        await page.getByTestId('sessions-status-filter-needs-you').click();
        await escape(page);
      },
    },
    {
      id: 'row-draft',
      caption: '**Draft.** A new session before its first message.',
      crop: 'sessions-draft-row',
      pad: 8,
      setup: async ({ page }) => {
        await openViewMenu(page);
        await page.getByTestId('sessions-tag-filter-clear').click();
        await escape(page);
        await page.locator('[data-project-head]').first().hover();
        await page.locator('[data-testid^="project-session-"]').first().click();
        await settled(page);
        await page.getByTestId('chat-composer-input').fill('Move the export to the queue');
        await page.getByTestId('sessions-draft-row').waitFor();
        await parkPointer(page);
      },
    },
  ],
};
