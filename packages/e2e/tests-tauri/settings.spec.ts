import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { openSettings, closeSettings, openTab } from '../helpers/tauri/settings.js';
test.describe('§settings', () => {
  let app: TauriAppFixture;

  test.beforeAll(async () => {
    app = await launchTauriApp();
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
  });

  test('the footer button shows the surface; All projects leaves it', async () => {
    const { page } = app;
    await openSettings(page);
    await expect(page.getByTestId('settings-surface')).toBeVisible();
    await closeSettings(page);
  });

  test('⌘, shows the surface via the global hotkey', async () => {
    const { page } = app;
    await expect(page.getByTestId('settings-surface')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+,');
    await expect(page.getByTestId('settings-surface')).toBeVisible({ timeout: 5_000 });
    await closeSettings(page);
  });

  test('six settings pages render their pane, including Keybindings', async () => {
    const { page } = app;

    await openSettings(page);
    const tabs = ['general', 'providers', 'keybindings', 'notifications', 'remote-access', 'history'];
    for (const tab of tabs) {
      await page.getByTestId(`settings-nav-${tab}`).click();
      await expect(page.getByTestId(`settings-pane-${tab}`)).toBeVisible({ timeout: 10_000 });
    }
    await closeSettings(page);
  });

  test('appearance controls apply a token change and persist across reload', async () => {
    const { page } = app;
    await openTab(page, 'general');

    await page.getByTestId('settings-appearance-mode-group').click();
    await page.getByTestId('settings-appearance-mode-dark').click();
    await page.getByTestId('settings-appearance-ui-scale-group').click();
    await page.getByTestId('settings-appearance-ui-scale-large').click();

    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).not.toHaveAttribute('data-scheme');

    await expect(page.getByTestId('settings-appearance-mode-group')).toHaveText('Dark');
    await expect(page.getByTestId('settings-appearance-ui-scale-group')).toHaveText('Large');

    await closeSettings(page);

    await page.reload();
    await waitConnected(page);

    await expect(page.locator('html')).toHaveClass(/dark/);

    await openTab(page, 'general');
    await expect(page.getByTestId('settings-appearance-mode-group')).toHaveText('Dark');
    await expect(page.getByTestId('settings-appearance-ui-scale-group')).toHaveText('Large');
    await closeSettings(page);
  });

  test('worktree-dir Save button appears only when dirty, and the value persists on reopen', async () => {
    const { page } = app;
    await openTab(page, 'history');

    const input = page.getByTestId('settings-worktree-dir-input');
    const save = page.getByTestId('settings-worktree-dir-save');
    await expect(input).toHaveValue('.worktrees');
    await expect(save).toHaveCount(0);

    await input.fill('.mf-e2e-worktrees');
    await expect(save).toBeVisible({ timeout: 3_000 });
    await save.click();
    await expect(save).toHaveCount(0, { timeout: 5_000 });

    await closeSettings(page);
    await openTab(page, 'history');
    await expect(page.getByTestId('settings-worktree-dir-input')).toHaveValue('.mf-e2e-worktrees');
    await closeSettings(page);
  });

  test('a notification toggle flips and persists across reopen', async () => {
    const { page } = app;
    await openTab(page, 'notifications');

    const toggle = page.getByTestId('settings-notify-task-complete-toggle');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false', { timeout: 5_000 });

    await closeSettings(page);
    await openTab(page, 'notifications');
    await expect(page.getByTestId('settings-notify-task-complete-toggle')).toHaveAttribute('aria-checked', 'false');
    await closeSettings(page);
  });

  test('a failed save restores the toggle and shows the reason', async () => {
    const { page } = app;

    await page.route('**/api/settings/general', async (route) => {
      if (route.request().method() === 'PUT') {
        await new Promise((r) => setTimeout(r, 400));
        await route.abort();
        return;
      }
      await route.continue();
    });

    await openTab(page, 'notifications');
    const toggle = page.getByTestId('settings-notify-session-error-toggle');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();

    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await expect(toggle).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 });

    await expect(page.getByText(/Not saved/)).toBeVisible();
    await page.unroute('**/api/settings/general');
    await closeSettings(page);
  });

  test('General shows the installed version under Updates', async () => {
    const { page } = app;
    await openTab(page, 'general');
    await expect(page.getByText('dev', { exact: true })).toBeVisible();
    await closeSettings(page);
  });

  test('Remote Access renders the named-tunnel, quick-tunnel, and devices sections', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');

    await expect(page.getByTestId('settings-remote-access-named-tunnel-section')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('settings-remote-access-quick-tunnel-section')).toBeVisible();
    await expect(page.getByTestId('settings-remote-access-devices-section')).toBeVisible();
    await expect(page.getByTestId('settings-remote-access-devices-section')).toContainText('No paired devices');

    await expect(page.getByTestId('settings-remote-access-pairing-section')).toBeVisible();
    const generate = page.getByTestId('pairing-generate-code');
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription('Start a tunnel to pair a device.');
    await closeSettings(page);
  });

  test('named-tunnel Save is disabled until both token and URL are filled', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');

    await page.getByTestId('named-tunnel-open').click();
    const save = page.getByTestId('named-tunnel-save');
    await expect(save).toBeDisabled();
    await expect(save).toHaveAccessibleDescription('Paste the token first');

    await page.getByTestId('named-tunnel-token-input').fill('cf-connector-token-e2e');
    await expect(save).toBeDisabled();
    await expect(save).toHaveAccessibleDescription('Enter the address first');

    await page.getByTestId('named-tunnel-url-input').fill('https://mainframe-e2e.example.com');
    await expect(save).toBeEnabled();
    await page.keyboard.press('Escape');

    await closeSettings(page);
  });

  test('quick-tunnel toggle is present and enabled (start left untriggered)', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');
    const toggle = page.getByTestId('quick-tunnel-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await closeSettings(page);
  });
});
