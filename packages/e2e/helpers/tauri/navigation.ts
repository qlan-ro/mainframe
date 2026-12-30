import { expect, type Page } from '@playwright/test';

export type SidebarView = 'tasks' | 'automations' | 'advisor' | 'settings';

const viewRoot = (page: Page, view: SidebarView | 'chats') =>
  page.locator(`[data-slot="sidebar"][data-view="${view}"]`);

/** Back to the projects, from whichever view the sidebar shows. */
export async function openChats(page: Page): Promise<void> {
  const chats = viewRoot(page, 'chats');
  if ((await chats.count()) === 0) await page.getByTestId('sidebar-back').click();
  await expect(chats).toBeVisible();
}

/** Opens a view the way a person does: Tasks from its row, Settings from the footer, the rest from the ⋯ menu. */
export async function openView(page: Page, view: SidebarView): Promise<void> {
  if ((await viewRoot(page, view).count()) > 0) return;
  if (view === 'settings') {
    await page.getByTestId('sidebar-settings').click();
  } else if (view === 'tasks') {
    await openChats(page);
    await page.getByTestId('sidebar-action-tasks').click();
  } else {
    await page.getByTestId('title-bar-more').click();
    await page.getByTestId(`title-bar-more-${view}`).click();
    await expect(page.getByTestId('title-bar-more-menu')).toHaveCount(0);
  }
  await expect(viewRoot(page, view)).toBeVisible();
}
