import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { closeMenus, waitForDialogScrimsGone } from '../helpers/tauri/menus.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { openModelPicker, pickModel } from '../helpers/tauri/model-picker.js';
import { daemonFetch } from '../fixtures/daemon.js';
import { openChats, openView } from '../helpers/tauri/navigation.js';

type SettingsTab = 'general' | 'providers' | 'keybindings' | 'notifications' | 'remote-access' | 'history';

async function providerSetting(adapterId: string, key: string): Promise<unknown> {
  const response = await daemonFetch('/api/settings/providers');
  const body = (await response.json()) as { data?: Record<string, Record<string, unknown>> };
  return body.data?.[adapterId]?.[key];
}

/** Shows Settings from the sidebar's footer (⌘, covered separately). */
async function openSettings(page: Page): Promise<void> {
  await waitForDialogScrimsGone(page);
  await openView(page, 'settings');
  await page.getByTestId('settings-surface').waitFor({ timeout: 10_000 });
}

/** Leaves Settings for the projects, so the next test starts clean. */
async function closeSettings(page: Page): Promise<void> {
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
async function openTab(page: Page, tab: SettingsTab): Promise<void> {
  await openSettings(page);
  await page.getByTestId(`settings-nav-${tab}`).click();
  await page.getByTestId(`settings-pane-${tab}`).waitFor({ timeout: 10_000 });
}

/** Shows Settings, the Providers tab, and a specific provider's sub-item + form. */
async function openProviderPane(page: Page, adapterId: string): Promise<void> {
  await openTab(page, 'providers');
  const row = page.getByTestId(`settings-provider-header-${adapterId}`);
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await page.getByTestId(`settings-pane-provider-${adapterId}`).waitFor({ timeout: 10_000 });
}

// ─── §26 Settings — chrome, General, Notifications, Providers, About, Remote Access ───────────

test.describe('§settings', () => {
  let app: TauriAppFixture;

  test.beforeAll(async () => {
    app = await launchTauriApp();
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
  });

  // ─── Chrome: show/leave, tab nav ──────────────────────────────────────────────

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

  test('all six tabs render their pane, including Keybindings', async () => {
    const { page } = app;
    // Show the surface ONCE, then navigate tabs in place — no overlay to
    // re-click through on a non-general tab (there is no dialog any more).
    await openSettings(page);
    const tabs: SettingsTab[] = ['general', 'providers', 'keybindings', 'notifications', 'remote-access', 'history'];
    for (const tab of tabs) {
      if (tab !== 'general') await page.getByTestId(`settings-nav-${tab}`).click();
      await expect(page.getByTestId(`settings-pane-${tab}`)).toBeVisible({ timeout: 10_000 });
    }
    await closeSettings(page);
  });

  // ─── General: appearance (client-persisted) ───────────────────────────────────

  // Two axes, not four: the `scheme` and `window-style` pickers were deleted with
  // the ocean/velvet schemes (store/theme.ts holds only `mode` + `uiScale`, and
  // `applyStoredTheme` strips `data-scheme` from <html> on every boot), so there is
  // no `data-scheme` reactive effect left to observe.
  test('appearance controls apply a token change and persist across reload', async () => {
    const { page } = app;
    await openTab(page, 'general');

    await page.getByTestId('settings-appearance-mode-group').click();
    await page.getByTestId('settings-appearance-mode-dark').click();
    await page.getByTestId('settings-appearance-ui-scale-group').click();
    await page.getByTestId('settings-appearance-ui-scale-large').click();

    // Immediate reactive effect: mode → <html>.dark (ThemeEffect).
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).not.toHaveAttribute('data-scheme');
    // ToggleGroup type="single" → role=radio + aria-checked. NOT toHaveClass: the
    // active fill is the variant class `data-[state=on]:bg-accent`, which every
    // option carries whether or not it is selected.
    await expect(page.getByTestId('settings-appearance-mode-group')).toHaveText('Dark');
    await expect(page.getByTestId('settings-appearance-ui-scale-group')).toHaveText('Large');

    await closeSettings(page);
    // Full reload proves localStorage persistence, not just in-memory zustand state.
    await page.reload();
    await waitConnected(page);

    await expect(page.locator('html')).toHaveClass(/dark/);

    await openTab(page, 'general');
    await expect(page.getByTestId('settings-appearance-mode-group')).toHaveText('Dark');
    await expect(page.getByTestId('settings-appearance-ui-scale-group')).toHaveText('Large');
    await closeSettings(page);
  });

  // ─── General: worktree directory (daemon-persisted) ───────────────────────────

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

  // ─── Notifications: leaf-patch persistence + resync-on-failure ────────────────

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

  test('a failed PATCH reverts the toggle via resync (leaf-patch with resync-on-failure)', async () => {
    const { page } = app;
    // Block only the write (PUT); the resync GET after the failure must still succeed. A short
    // delay before aborting keeps the optimistic-flip window observable (otherwise the abort +
    // resync round-trip can resolve inside a single assertion poll tick, on localhost).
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
    // Optimistic flip happens immediately...
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    // ...then the failed PUT triggers a GET resync that restores the server's true value.
    await expect(toggle).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 });

    await page.unroute('**/api/settings/general');
    await closeSettings(page);
  });

  // ─── Providers: exec path, session mode, model, toggles (all daemon-persisted) ─

  test('Providers nav lists the claude adapter and opens its config form', async () => {
    const { page } = app;
    await openTab(page, 'providers');
    await expect(page.getByTestId('settings-provider-header-claude')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('settings-provider-header-claude').click();
    await expect(page.getByTestId('settings-provider-header-claude')).toBeVisible();
    await expect(page.getByTestId('settings-pane-provider-claude')).toBeVisible();
    await closeSettings(page);
  });

  test('executable path commits on blur and persists on reopen', async () => {
    const { page } = app;
    await openProviderPane(page, 'claude');

    const input = page.getByTestId('settings-claude-executable-path-input');
    await input.fill('/usr/local/bin/claude-e2e');
    await page.keyboard.press('Tab');

    await closeSettings(page);
    await openProviderPane(page, 'claude');
    await expect(page.getByTestId('settings-claude-executable-path-input')).toHaveValue('/usr/local/bin/claude-e2e');
    await closeSettings(page);
  });

  test('default session mode persists on reopen', async () => {
    const { page } = app;
    await openProviderPane(page, 'claude');

    const yolo = page.getByTestId('settings-permissions-group');
    await yolo.click();
    await page.getByTestId('settings-permissions-yolo').click();
    await expect(yolo).toHaveText('Unattended');

    await closeSettings(page);
    await openProviderPane(page, 'claude');
    await expect(page.getByTestId('settings-permissions-group')).toHaveText('Unattended');
    await closeSettings(page);
  });

  test('default model dropdown pick persists on reopen', async () => {
    const { page } = app;
    await openProviderPane(page, 'claude');

    const trigger0 = page.getByTestId('settings-claude-model-dropdown-trigger');
    const currentLabel = (await trigger0.textContent())?.trim() ?? '';
    await trigger0.click();
    // The daemon probes the REAL `claude` CLI on PATH at startup
    // (packages/core/.../claude/probe-models.ts) and, when it responds within
    // the probe timeout, REPLACES the static CLAUDE_MODELS fallback with the
    // live-installed catalog — so the option ids here depend on whichever CLI
    // version the host machine has (an earlier hardcoded `opus[1m]` pick broke
    // when a CLI update dropped that id). Skip BOTH `default`-id options (the
    // synthetic "Default (CLI picks)" AND the probed catalog's own default
    // alias — picking either is the clear-sentinel no-op) and skip whatever is
    // currently selected (picking the current value would assert nothing).
    const options = page.locator(
      '[data-testid^="composer-model-select-option-"]:not([data-testid="composer-model-select-option-default"])',
    );
    await expect(options.first()).toBeVisible({ timeout: 5_000 });
    const labels = await options.allTextContents();
    const pickIndex = labels.findIndex((l) => l.trim() !== '' && l.trim() !== currentLabel);
    expect(pickIndex).toBeGreaterThanOrEqual(0);
    const option = options.nth(pickIndex);
    const label = labels[pickIndex]!.trim();
    await option.click();
    await page.keyboard.press('Escape');

    const trigger = page.getByTestId('settings-claude-model-dropdown-trigger');
    await expect(trigger).toContainText(label!);

    await closeSettings(page);
    await openProviderPane(page, 'claude');
    await expect(trigger).toContainText(label!, { timeout: 5_000 });
    await closeSettings(page);
  });

  test('system-prompt and plan-mode toggles persist on reopen', async () => {
    const { page } = app;
    await openProviderPane(page, 'claude');

    const systemPrompt = page.getByTestId('settings-claude-system-prompt-toggle');
    const planMode = page.getByTestId('settings-plan-mode');
    await expect(systemPrompt).toHaveAttribute('aria-checked', 'false');
    await expect(planMode).toHaveAttribute('aria-checked', 'false');
    await systemPrompt.click();
    await planMode.click();
    await expect(systemPrompt).toHaveAttribute('aria-checked', 'true');
    await expect(planMode).toHaveAttribute('aria-checked', 'true');

    await closeSettings(page);
    await openProviderPane(page, 'claude');
    await expect(page.getByTestId('settings-claude-system-prompt-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('settings-plan-mode')).toHaveAttribute('aria-checked', 'true');
    await closeSettings(page);
  });

  test('General shows the installed version under Updates', async () => {
    const { page } = app;
    await openTab(page, 'general');
    await expect(page.getByText('dev', { exact: true })).toBeVisible();
    await closeSettings(page);
  });

  // ─── Remote Access: section containers + form validation only (no live tunnel) ─

  test('Remote Access renders the named-tunnel, quick-tunnel, and devices sections', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');
    // No named-tunnel config exists in a fresh e2e daemon, so TunnelControl renders the
    // quick-tunnel section too (NamedTunnelSection + QuickTunnelSection are mutually
    // exclusive only once a named config is saved — see TunnelControl.tsx).
    await expect(page.getByTestId('settings-remote-access-named-tunnel-section')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('settings-remote-access-quick-tunnel-section')).toBeVisible();
    await expect(page.getByTestId('settings-remote-access-devices-section')).toBeVisible();
    await expect(page.getByTestId('settings-remote-access-devices-section')).toContainText('No paired devices.');
    // Pairing stays off until a tunnel is verified-reachable — not reached here.
    await expect(page.getByTestId('settings-remote-access-pairing-section')).toBeVisible();
    await expect(page.getByTestId('pairing-generate-code')).toBeDisabled();
    await closeSettings(page);
  });

  test('named-tunnel Save is disabled until both token and URL are filled', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');

    await page.getByTestId('named-tunnel-open').click();
    const save = page.getByTestId('named-tunnel-save');
    await expect(save).toBeDisabled();

    await page.getByTestId('named-tunnel-token-input').fill('cf-connector-token-e2e');
    await expect(save).toBeDisabled();

    await page.getByTestId('named-tunnel-url-input').fill('https://mainframe-e2e.example.com');
    await expect(save).toBeEnabled();
    await page.keyboard.press('Escape');

    // TODO(app-tauri): do not click Save — it calls tunnel.start(), which spawns a real
    // cloudflared process and reaches the network. Live tunnel start/stop is out of scope
    // per the shared brief ("external network"); this test only proves the field validation gate.
    await closeSettings(page);
  });

  test('quick-tunnel toggle is present and enabled (start left untriggered)', async () => {
    const { page } = app;
    await openTab(page, 'remote-access');
    const toggle = page.getByTestId('quick-tunnel-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveText('Start');
    // TODO(app-tauri): do not click — Start calls tunnel.start(), a real trycloudflare.com
    // tunnel (external network). Pre-toggle UI only, per the shared brief.
    await closeSettings(page);
  });
});

// ─── §26 Settings — tuning inheritance (legacy IT4/IT5) ────────────────────────────────────────

test.describe('§settings tuning inheritance', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    // A registered project with ZERO sessions is the app's boot dead-end:
    // ChatSurface's useZeroSessionBootPicker force-opens the "New session in…"
    // DropdownMenu 1.5s after the app settles, and that modal layer swallows the
    // clicks inside the Settings dialog this test opens on top of it (the
    // `settings-mock-cli-default-effort` Select trigger reported "visible, enabled
    // and stable" while the dialog overlay intercepted every click). Any session
    // removes the state, so this one takes the DEFAULT adapter rather than
    // mock-cli: the test still skips gracefully when mock-cli is unregistered, and
    // a hard-coded adapter here would make that a beforeAll failure instead.
    await createTauriChat(app.page, project.projectId);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('a new chat inherits a provider default effort; a per-chat override does not mutate the provider default', async () => {
    const { page } = app;

    // Requires the mock-cli adapter (only registered under E2E_MODE=mock) with its
    // capability-declaring opus-tier model — mirrors composer.spec.ts's skip-gracefully pattern.
    await openTab(page, 'providers');
    const providerItem = page.getByTestId('settings-provider-header-mock-cli');
    if (!(await providerItem.isVisible({ timeout: 5_000 }).catch(() => false))) {
      await closeSettings(page);
      test.skip(true, 'mock-cli adapter not registered in this environment (needs E2E_MODE=mock)');
      return;
    }
    if ((await providerItem.getAttribute('aria-expanded')) !== 'true') await providerItem.click();
    await page.getByTestId('settings-pane-provider-mock-cli').waitFor({ timeout: 10_000 });

    // Switch the provider default model to the opus-tier one (declares xhigh+max efforts).
    await page.getByTestId('settings-mock-cli-model-dropdown-trigger').click();
    await page.getByTestId('composer-model-select-option-claude-opus-4-5-20251001').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => providerSetting('mock-cli', 'defaultModel')).toBe('claude-opus-4-5-20251001');
    await closeSettings(page);
    await openProviderPane(page, 'mock-cli');

    // Set the provider default effort to 'high'.
    const providerEffort = page.getByTestId('settings-mock-cli-model-dropdown-trigger');
    await expect(providerEffort).toBeVisible({ timeout: 5_000 });
    await providerEffort.click();
    await page.getByTestId('composer-model-select-option-claude-opus-4-5-20251001').hover();
    await page.getByTestId('composer-model-claude-opus-4-5-20251001-bar-high').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => providerSetting('mock-cli', 'defaultEffort')).toBe('high');
    await expect(providerEffort).toContainText(/high/i);

    await closeSettings(page);

    // Create a brand-new chat on the mock-cli adapter. Nothing here sends a message
    // or reloads first, so the useSessionListRouter navigation race documented in
    // chat.spec.ts's mid-test createTauriChat note does not apply.
    await createTauriChat(page, project.projectId, 'default', 'mock-cli');

    // The opus-tier model's tuning must show the EFFECTIVE effort checked
    // (chat override → provider default → model default). A fresh chat has no
    // override, so it inherits the provider default set above.
    const opusId = 'claude-opus-4-5-20251001';
    await openModelPicker(page);
    await pickModel(page, opusId);
    await expect(page.getByTestId(`composer-model-${opusId}-tuning`)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId(`composer-model-${opusId}-effort-high`)).toHaveAttribute('data-state', 'checked');

    // Explicitly override the per-chat effort to 'low'.
    await page.getByTestId(`composer-model-${opusId}-effort-low`).click();
    await expect(page.getByTestId(`composer-model-${opusId}-effort-low`)).toHaveAttribute('data-state', 'checked');
    await closeMenus(page);

    // The provider default in Settings must be unaffected by the chat-level override.
    // Assert the DAEMON first so a failure attributes itself: if the stored value is
    // still 'high' and only the pane disagrees, that is the pane rendering its
    // "Inherit (model default)" sentinel before its own fetch resolves — not the
    // override having clobbered the provider default, which is what this test is for.
    await expect.poll(() => providerSetting('mock-cli', 'defaultEffort')).toBe('high');
    await openTab(page, 'providers');
    await openProviderPane(page, 'mock-cli');
    await expect(page.getByTestId('settings-mock-cli-model-dropdown-trigger')).toContainText(/high/i, {
      timeout: 10_000,
    });
    await closeSettings(page);
  });
});
