import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { closeMenus } from '../helpers/tauri/menus.js';
import { openModelPicker, pickModel } from '../helpers/tauri/model-picker.js';
import { daemonFetch, fetchRoute } from '../fixtures/daemon.js';
import { closeSettings, openTab } from '../helpers/tauri/settings.js';
async function providerSetting(adapterId: string, key: string): Promise<unknown> {
  const response = await daemonFetch('/api/settings/providers');
  const body = (await response.json()) as { data?: Record<string, Record<string, unknown>> };
  return body.data?.[adapterId]?.[key];
}

async function openProviderPane(page: Page, adapterId: string): Promise<void> {
  await openTab(page, 'providers');
  const row = page.getByTestId(`settings-provider-header-${adapterId}`);
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await page.getByTestId(`settings-pane-provider-${adapterId}`).waitFor({ timeout: 10_000 });
}
test.describe('§settings providers', () => {
  let app: TauriAppFixture;

  test.beforeAll(async () => {
    app = await launchTauriApp({
      beforeNavigate: async (page) => {
        await page.route('**/api/adapters', async (route) => {
          const response = await fetchRoute(route);
          const json = await response.json();
          const claude = json.data.find((adapter: { id: string }) => adapter.id === 'claude');
          claude.installed = true;
          await route.fulfill({ response, json });
        });
      },
    });
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
  });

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

    await page.getByTestId('settings-claude-program').focus();
    await page.getByTestId('settings-claude-program').click();
    await page.getByTestId('settings-claude-change-program').click();
    const input = page.getByTestId('settings-claude-executable-path-input');
    const original = await input.inputValue();
    await input.fill('/usr/local/bin/claude-e2e');
    await page.keyboard.press('Tab');

    await closeSettings(page);
    await openProviderPane(page, 'claude');
    if (!(await input.isVisible())) {
      await page.getByTestId('settings-claude-program').focus();
      await page.getByTestId('settings-claude-program').click();
      await page.getByTestId('settings-claude-change-program').click();
    }
    await expect(page.getByTestId('settings-claude-executable-path-input')).toHaveValue('/usr/local/bin/claude-e2e');
    await input.fill(original);
    await input.blur();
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
});
test.describe('§settings tuning inheritance', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);

    await createTauriChat(app.page, project.projectId);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('a new chat inherits a provider default effort; a per-chat override does not mutate the provider default', async () => {
    const { page } = app;

    await setMockDefaults(page);
    await verifyOverride(page, project.projectId);
  });
});
async function setMockDefaults(page: Page) {
  await openTab(page, 'providers');
  const providerItem = page.getByTestId('settings-provider-header-mock-cli');
  await expect(providerItem).toBeVisible({ timeout: 10_000 });
  if ((await providerItem.getAttribute('aria-expanded')) !== 'true') await providerItem.click();
  await page.getByTestId('settings-pane-provider-mock-cli').waitFor({ timeout: 10_000 });

  await page.getByTestId('settings-mock-cli-model-dropdown-trigger').click();
  await page.getByTestId('composer-model-select-option-claude-opus-4-5-20251001').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => providerSetting('mock-cli', 'defaultModel')).toBe('claude-opus-4-5-20251001');
  await closeSettings(page);
  await openProviderPane(page, 'mock-cli');

  const providerEffort = page.getByTestId('settings-mock-cli-model-dropdown-trigger');
  await expect(providerEffort).toBeVisible({ timeout: 5_000 });
  await providerEffort.click();
  await page.getByTestId('composer-model-select-option-claude-opus-4-5-20251001').hover();
  await page.getByTestId('composer-model-claude-opus-4-5-20251001-bar-high').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => providerSetting('mock-cli', 'defaultEffort')).toBe('high');
  await expect(providerEffort).toContainText(/high/i);

  await closeSettings(page);
}
async function verifyOverride(page: Page, projectId: string) {
  await createTauriChat(page, projectId, 'default', 'mock-cli');

  const opusId = 'claude-opus-4-5-20251001';
  await openModelPicker(page);
  await pickModel(page, opusId);
  await expect(page.getByTestId(`composer-model-${opusId}-tuning`)).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId(`composer-model-${opusId}-effort-high`)).toHaveAttribute('data-state', 'checked');

  await page.getByTestId(`composer-model-${opusId}-effort-low`).click();
  await expect(page.getByTestId(`composer-model-${opusId}-effort-low`)).toHaveAttribute('data-state', 'checked');
  await closeMenus(page);

  await expect.poll(() => providerSetting('mock-cli', 'defaultEffort')).toBe('high');
  await openProviderPane(page, 'mock-cli');
  await expect(page.getByTestId('settings-mock-cli-model-dropdown-trigger')).toContainText(/high/i, {
    timeout: 10_000,
  });
  await closeSettings(page);
}
