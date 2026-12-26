/**
 * §window-states — the first-run tutorial tour and the connection overlay for app-tauri browser mode.
 *
 * Spec: docs/plans/2026-07-03-tauri-e2e-test-plan.md #31 (Cluster D, P3).
 * UI-only surface — no recording needed (no agent turn is ever sent).
 *
 * Source: packages/ui/src/features/tour/
 * {TutorialOverlay,WsTourLabel,use-first-run-tour} + packages/ui/src/store/tutorial.ts;
 * packages/ui/src/app/ConnectionOverlay.tsx + useConnectionState.ts;
 * packages/ui/src/features/shared/ErrorState.tsx.
 *
 * Testid reference (verified against source):
 *   tour-label-card — a contextual tip
 *   connection-overlay                  — ConnectionOverlay (default testId, App.tsx local-disconnect usage)
 *
 * Not asserted (verified absent / not reachable from browser-mode e2e — see report):
 *   - ErrorState (`error-state-root` etc.) — no deliberate crash route exists to trip
 *     MfErrorBoundary from e2e; covered by unit tests. e2e-skip per plan.
 */

import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, cleanupTauriProject } from '../helpers/tauri/setup.js';
import { waitConnected } from '../helpers/tauri/wait.js';

// ─── §window-states First-run tour ───────────────────────────────────────────

test('a first project leaves the window ready to use without a tour', async () => {
  const app = await launchTauriApp({ suppressTour: false });
  try {
    const project = await createTauriProject(app.page);
    try {
      await waitConnected(app.page);
      const search = app.page.getByTestId('main-toolbar-search');
      await expect(search).toBeVisible();
      await expect(app.page.getByTestId('tour-label-card')).toHaveCount(0);
      await search.click();
      await expect(app.page.getByTestId('search-palette-input')).toBeVisible();
    } finally {
      cleanupTauriProject(project);
    }
  } finally {
    await closeTauriApp(app);
  }
});

// ─── §window-states Connection overlay ───────────────────────────────────────

test.describe('§window-states Connection overlay', () => {
  let app: TauriAppFixture;

  test.beforeAll(async () => {
    app = await launchTauriApp();
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
  });

  test('a local daemon health outage shows the reconnect overlay; recovery hides it', async () => {
    const { page } = app;

    await expect(page.getByTestId('connection-overlay')).toHaveCount(0);

    // useConnectionState.ts derives `state` from a plain client-side
    // `fetch('http://127.0.0.1:<port>/health')` poll (POLL_INTERVAL_MS=2000) — there
    // is no window-exposed store hook to flip it directly, and killing this describe's
    // own daemon process (rather than the *shared* fixture — each describe owns its
    // own launchTauriApp/daemon) would still need a real restart to test recovery.
    // Intercepting the health request at the network layer is the clean,
    // client-reachable equivalent: it never touches the daemon process, so nothing
    // leaks to any other describe (page/route scope dies with this describe's afterAll).
    await page.route('**/health', (route) => route.abort());

    await expect(page.getByTestId('connection-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('connection-overlay')).toContainText('Reconnecting to daemon');

    await page.unroute('**/health');

    await expect(page.getByTestId('connection-overlay')).toHaveCount(0, { timeout: 15_000 });
  });
});

// ─── §window-states ErrorState ───────────────────────────────────────────────

test.describe('§window-states ErrorState', () => {
  test('MfErrorBoundary renders ErrorState on a render crash', () => {
    test.skip(
      true,
      'TODO(app-tauri): no deliberate crash route exists to trip MfErrorBoundary from e2e; ' +
        'ErrorState is covered by unit tests (features/shared/__tests__/ErrorState.test.tsx). See report.',
    );
  });
});
