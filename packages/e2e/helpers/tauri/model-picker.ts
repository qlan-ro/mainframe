import { expect, type Page } from '@playwright/test';
import { closeMenus } from './menus.js';

const option = (page: Page, id: string) => page.getByTestId(`composer-model-select-option-${id}`);

export async function openModelPicker(page: Page): Promise<void> {
  await closeMenus(page);
  await page.getByTestId('composer-model-select').click();
  await expect(page.locator('[data-testid^="composer-model-select-option-"]').first()).toBeVisible({ timeout: 10_000 });
}

/** Picks a model in the open picker, which stays open on it. */
export async function pickModel(page: Page, id: string): Promise<void> {
  await option(page, id).click();
  await expect(option(page, id)).toHaveAttribute('aria-selected', 'true');
}
