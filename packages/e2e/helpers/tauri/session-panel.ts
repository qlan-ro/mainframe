import type { Page } from '@playwright/test';

/**
 * Dismiss a floating panel with Escape, retrying the press because a transient
 * Radix layer can legitimately eat one.
 *
 * ANY open Radix layer consumes an Escape — its DismissableLayer calls
 * `preventDefault`, and the panel's own handler bails on `defaultPrevented` by
 * design ("an open dialog owns Escape", use-session-panel-state.ts). A toggle
 * click leaves the pointer on a `Hint`-wrapped button and focus inside it, so
 * both doors have to be shut before Escape can reach the panel: one real click
 * on the floating panel's own title shuts both at once (closes any open
 * tooltip outright, and takes hover off the toggle without landing on
 * something that opens a layer of its own), which merely moving the pointer
 * does not.
 */
export async function dismissOverlayWithEscape(page: Page): Promise<void> {
  const overlay = page.getByTestId('session-panel-overlay');
  await overlay.getByRole('heading', { name: 'Session' }).click();
  for (let attempt = 0; attempt < 3 && (await overlay.count()) > 0; attempt++) {
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached', timeout: 1_500 }).catch(() => {
      /* expected when a transient layer ate this press instead of the panel */
    });
  }
}
