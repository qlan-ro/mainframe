import type { Page } from '@playwright/test';

/**
 * Sends a right column that slid over the page away with Escape. An open tooltip takes an Escape
 * first, so one real click on the column's own header closes it, and the press is repeated.
 */
export async function dismissOverlayWithEscape(page: Page): Promise<void> {
  const overlay = page.getByTestId('right-column');
  await overlay.locator('header').click({ position: { x: 200, y: 24 } });
  for (let attempt = 0; attempt < 3 && (await overlay.count()) > 0; attempt++) {
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached', timeout: 1_500 }).catch(() => {
      /* expected when a transient layer ate this press instead of the panel */
    });
  }
}
