import { expect, type Page } from '@playwright/test';

export async function openHome(page: Page): Promise<void> {
  await page.getByTestId('sidebar-action-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
}

export async function openProjectPage(page: Page, projectId: string): Promise<void> {
  await page.getByTestId(`project-home-${projectId}`).click();
  await expect(page.getByTestId(`project-home-${projectId}`)).toHaveAttribute('data-active', 'true');
  await expect(page.getByTestId('page-divider')).toBeVisible();
}
