import { expect, type Page } from '@playwright/test';

export async function expandActivity(page: Page): Promise<void> {
  const toggle = page.getByTestId('session-panel-activity-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
