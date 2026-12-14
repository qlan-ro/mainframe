import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { DAEMON_PORT, daemonFetch, fetchRoute } from '../fixtures/daemon.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { sendMessage, waitConnected, waitForIdle } from '../helpers/tauri/wait.js';

const ADAPTERS_URL = `http://127.0.0.1:${DAEMON_PORT}/api/adapters`;
const ACTIVE_PROVIDER = process.env['E2E_MODE'] === 'mock' ? 'mock-cli' : 'claude';

interface ProviderAvailability {
  id: string;
  installed: boolean;
  models: { id: string; label: string }[];
}

test.describe('§composer provider availability and session lock', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'messaging' });
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId, 'default', ACTIVE_PROVIDER);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('M4: installed providers are selectable before the first message; unavailable providers are disabled @real', async () => {
    const { page } = app;
    const response = await daemonFetch('/api/adapters');
    expect(response.ok).toBe(true);
    const { data: providers } = (await response.json()) as { data: ProviderAvailability[] };
    expect(providers).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: ACTIVE_PROVIDER, installed: true })]),
    );

    await page.getByTestId('composer-model-select').click();
    await expect(page.locator('[data-testid^="composer-adapter-select-option-"]')).toHaveCount(providers.length);
    for (const provider of providers) {
      expect(typeof provider.installed).toBe('boolean');
      const tab = page.getByTestId(`composer-adapter-select-option-${provider.id}`);
      await expect(tab).toBeVisible();
      await expect(tab).toBeEnabled({ enabled: provider.installed });
    }
    await expect(page.getByTestId(`composer-adapter-select-option-${ACTIVE_PROVIDER}`)).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // Before the first message a tile picks its provider at once, so nothing needs explaining.
    await expect(page.getByTestId('composer-provider-note')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('composer-provider-model-popover')).toHaveCount(0);
  });

  test('sending the first message leaves an installed alternative browsable, not locked (provider-switch-in-place)', async () => {
    const { page } = app;
    // Fix only alternative-provider availability; chat creation and the first turn use the real daemon.
    // Codex isn't actually installed in this sandbox (empty fallback catalog), so a fake model is
    // injected too — just enough for the browsing UI to render a pickable row.
    await page.route(ADAPTERS_URL, async (route) => {
      const response = await fetchRoute(route);
      const body = await response.json();
      body.data = (body.data as ProviderAvailability[]).map((provider) =>
        provider.id === 'codex'
          ? { ...provider, installed: true, models: [{ id: 'fake-codex-model', label: 'Fake Codex Model' }] }
          : provider,
      );
      await route.fulfill({ response, json: body });
    });
    await page.reload();
    await waitConnected(page);
    await sessionsSidebar(page).row(chatId).click();

    const active = page.getByTestId(`composer-adapter-select-option-${ACTIVE_PROVIDER}`);
    const alternative = page.getByTestId('composer-adapter-select-option-codex');
    await page.getByTestId('composer-model-select').click();
    await expect(active).toBeEnabled();
    await expect(alternative).toBeEnabled();
    await expect(alternative).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('composer-adapter-locked-codex')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('composer-provider-model-popover')).toHaveCount(0);

    await sendMessage(page, 'List the files in this project using bash ls.');
    await waitForIdle(page, 90_000);
    await page.getByTestId('composer-model-select').click();

    // Per docs/specs/2026-10-06-provider-switch-in-place.md: after the first
    // message, a tab click no longer switches the chat directly — it only
    // browses that provider's catalog. The old copy and the
    // `composer-adapter-locked-<id>` wrapper are gone; the alternative tile
    // stays enabled, and picking one of its models switches in place.
    await expect(active).toBeEnabled();
    await expect(active).toHaveAttribute('aria-selected', 'true');
    await expect(alternative).toBeEnabled();
    await expect(page.getByTestId('composer-adapter-locked-codex')).toHaveCount(0);

    // Browsing the alternative's catalog only changes which catalog the picker
    // shows (the tile's own selected state), and says what a pick would do —
    // it does not touch the chat's active provider.
    await alternative.click();
    await expect(page.getByTestId('composer-provider-note')).toContainText(
      'Picking a model switches this chat to Codex. It gets the history with your next message.',
    );
    await expect(alternative).toHaveAttribute('aria-selected', 'true');

    // Closing the picker without picking a model leaves the chat where it was
    // (picking one switches at once; codex is only faked as installed here, so
    // that is provider-switch.spec.ts's case).
    await expect(page.getByTestId('composer-model-select-option-fake-codex-model')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('composer-provider-model-popover')).toHaveCount(0);

    // Reopening the picker shows the active provider selected again — browsing
    // never switched anything.
    await page.getByTestId('composer-model-select').click();
    await expect(page.getByTestId(`composer-adapter-select-option-${ACTIVE_PROVIDER}`)).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.keyboard.press('Escape');
  });
});
