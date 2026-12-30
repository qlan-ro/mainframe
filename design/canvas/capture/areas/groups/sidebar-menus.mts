import { openViewMenu } from '../../../../../packages/e2e/helpers/tauri/projects.js';
import type { Page } from '../../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { escape, seedWorkbench, stubUsage } from '../../seed.mts';
import type { CaptureGroup } from '../../types.mts';
import { archiveStates } from './sidebar-archive.mts';
import { BESIDE, FORK, list, row, UNREAD } from './sidebar-seed.mts';

async function card(page: Page, title: string): Promise<void> {
  await escape(page);
  // The previous card lingers past the pointer; it must not stand in for this one.
  await page.getByTestId('sessions-meta-card').waitFor({ state: 'detached' });
  await row(page, title).hover();
  await page.getByTestId('sessions-meta-card-title').filter({ hasText: title }).waitFor();
}

export const menus: CaptureGroup = {
  board: 'Shell-SidebarMenus',
  before: stubUsage,
  seed: list,
  states: [
    {
      id: 'filter-open',
      caption: '**View.** Which projects and sessions the sidebar lists, their order, and archived ones.',
      crop: BESIDE,
      setup: async ({ page }) => openViewMenu(page),
    },
    {
      id: 'filter-active',
      caption: '**Filter in use.** The button turns blue; “Clear filters” drops it all.',
      crop: BESIDE,
      setup: async ({ page }) => page.getByTestId('sessions-status-filter-needs-you').click(),
    },
    {
      id: 'sort-open',
      caption: '**Group by.** Choose project, status or day.',
      crop: BESIDE,
      setup: async ({ page }) => {
        await page.getByTestId('sessions-tag-filter-clear').click();
        await page.getByTestId('sessions-group').click();
      },
    },
    {
      id: 'project-menu',
      caption: '**Project menu.** Open the menu beside the project name.',
      crop: BESIDE,
      setup: async ({ page, vars }) => {
        await page.keyboard.press('Escape');
        await escape(page);
        await page.getByTestId('project-home-' + vars.atlas).hover();
        await page.getByTestId('project-more-' + vars.atlas).click();
      },
    },
    {
      id: 'context-menu',
      caption: '**Row menu.** Right-click, or the keyboard’s menu key.',
      crop: BESIDE,
      setup: async ({ page }) => {
        await escape(page);
        await row(page, 'Review the statement totals').click({ button: 'right' });
      },
    },
    {
      id: 'card-full',
      caption: '**Hover card.** Provider, project, worktree, PR and tags.',
      crop: BESIDE,
      setup: async ({ page }) => card(page, UNREAD),
    },
    {
      id: 'card-missing',
      caption: '**Worktree missing.** The warning is on the card; the row keeps its time.',
      crop: [0, 48, 720, 700],
      setup: async ({ page }) => card(page, 'Add idempotency keys to transfers'),
    },
    {
      id: 'card-fork',
      caption: '**Fork.** The parent’s name opens it.',
      crop: [0, 48, 720, 700],
      setup: async ({ page }) => card(page, FORK[0]),
    },
    {
      id: 'card-temporary',
      caption: '**Temporary, no project.**',
      crop: [0, 200, 720, 700],
      setup: async ({ page }) => card(page, 'What does CORS preflight cache?'),
    },
    ...archiveStates(row),
  ],
};

/** Keyboard focus in a row opens its hover card. The next move of the pointer closes it. */
async function dismissCard(page: Page): Promise<void> {
  await page.waitForTimeout(700);
  await page.mouse.move(1, 1);
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => !document.querySelector('[data-testid="sessions-meta-card"]'));
}

export const editing: CaptureGroup = {
  board: 'Shell-SidebarErrors',
  before: stubUsage,
  seed: async (ctx) => {
    const { chats } = await seedWorkbench(ctx.page);
    ctx.vars['last'] = chats.at(-1)!;
  },
  states: [
    {
      id: 'rename',
      caption: '**Rename.** The title turns into a field on the same row; focus is the solid 2 px line (C3).',
      crop: [0, 0, 600, 560],
      setup: async ({ page, vars }) => {
        await page.locator(`[data-testid="sessions-row"][data-chat-id="${vars['last']}"]`).click({ button: 'right' });
        await page.getByTestId('sessions-ctx-rename').click();
        await page.getByTestId('sessions-rename-input').first().focus();
        // Not parkPointer: losing focus would save the name and close the field.
        await dismissCard(page);
      },
      wait: 1_200,
    },
    {
      id: 'tag-name-error',
      caption: '**Tag name not allowed.** The reason is muted rose (`fail`, S6).',
      crop: [0, 0, 720, 560],
      setup: async ({ page, vars }) => {
        await escape(page);
        await page.locator(`[data-testid="sessions-row"][data-chat-id="${vars['last']}"]`).click({ button: 'right' });
        await page.getByTestId('sessions-ctx-tags').click();
        const popover = page.getByTestId('sessions-tag-popover');
        await popover.waitFor();
        await popover.locator('input').first().fill('release, urgent');
        await page.keyboard.press('Enter');
        await page.getByTestId('sessions-tag-popover-name-error').waitFor();
        await dismissCard(page);
      },
      wait: 1_200,
    },
  ],
};
