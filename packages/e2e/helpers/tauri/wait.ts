import type { Page } from '@playwright/test';
import { composer } from './page-objects.js';

/** Submit a message through the composer. */
export async function sendMessage(page: Page, text: string): Promise<void> {
  await composer(page).submit(text);
}

/**
 * Wait until the app shows a connected daemon.
 *
 * The old `app-status-bar` ("Daemon Connected" text) was retired (~2026-06-23) — connection
 * status now lives in the sidebar footer's daemon trigger (`DaemonFooterStatus.tsx`), whose
 * `ConnDot` renders `aria-label="Connected"` once `useConnectionStatus().state === 'connected'`.
 */
export async function waitConnected(page: Page, timeout = 20_000): Promise<void> {
  await page.locator('[data-testid="shell-rail-daemon"]').locator('[aria-label="Connected"]').waitFor({ timeout });
}

/**
 * Waits for a turn to have run and ended. The progress line is in the page exactly while a turn
 * is live, though of no height while text streams, so this waits for it to attach and then to go:
 * right after a send it is not there yet, and its absence alone would pass before the turn began.
 */
export async function waitForIdle(page: Page, timeout = 60_000): Promise<void> {
  const live = page.getByTestId('chat-turn-progress').first();
  // A replayed turn can be over before this looks.
  await live.waitFor({ state: 'attached', timeout: Math.min(timeout, 5_000) }).catch(() => {});
  await live.waitFor({ state: 'detached', timeout });
}

/**
 * Lights the workspace if it is not, and waits until its panel has slid to rest
 * (W4). Anything measured before that is mid-slide. Idempotent, so a retry that
 * starts from a fresh app gets the same panel as a run that got here in order.
 */
export async function openWorkspaceAtRest(page: Page): Promise<void> {
  const panel = page.locator('[data-surface="workspace"]');
  if ((await panel.count()) === 0) await page.getByTestId('surface-rail-workspace').click();
  await page.locator('[data-surface="workspace"][data-slide="open"]').waitFor({ timeout: 10_000 });
}
