import { expect, type Page } from '@playwright/test';

export async function openHome(page: Page): Promise<void> {
  await page.getByTestId('sidebar-action-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
}

export async function openProjectPage(page: Page, projectId: string): Promise<void> {
  await page.getByTestId(`project-home-${projectId}`).click();
  await expect(page.getByTestId(`project-home-${projectId}`)).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('page-tab-overview')).toBeVisible();
}

type PageTab = 'overview' | 'chat';

export async function expectPageTab(page: Page, tab: PageTab): Promise<void> {
  await expect(page.getByTestId(`page-tab-${tab}`)).toHaveAttribute('data-state', 'active');
}

export async function choosePageTab(page: Page, tab: PageTab): Promise<void> {
  await page.getByTestId(`page-tab-${tab}`).click();
  await expectPageTab(page, tab);
}
