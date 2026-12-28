import { expect, type Page } from '@playwright/test';
import { waitForDialogScrimsGone } from './menus.js';
import { openChats, openView } from './navigation.js';

type SettingsTab = 'general' | 'providers' | 'keybindings' | 'notifications' | 'remote-access' | 'history';
/** Shows Settings from the sidebar's footer (⌘, covered separately). */
export async function openSettings(page: Page): Promise<void> {
  await waitForDialogScrimsGone(page);
  await openView(page, 'settings');
  await page.getByTestId('settings-surface').waitFor({ timeout: 10_000 });
}

/** Leaves Settings for the projects, so the next test starts clean. */
export async function closeSettings(page: Page): Promise<void> {
  if (
    await page
      .getByTestId('settings-surface')
      .isVisible()
      .catch(() => false)
  ) {
    await openChats(page);
    await expect(page.getByTestId('settings-surface')).toHaveCount(0, { timeout: 5_000 });
  }
}

/** Shows Settings on a tab. The view keeps the tab picked last, so General is clicked too. */
export async function openTab(page: Page, tab: SettingsTab): Promise<void> {
  await openSettings(page);
  await page.getByTestId(`settings-nav-${tab}`).click();
  await page.getByTestId(`settings-pane-${tab}`).waitFor({ timeout: 10_000 });
}
