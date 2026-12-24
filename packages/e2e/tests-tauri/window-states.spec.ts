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
 *   project-add                          — Projects header "+", the tour's first anchor
 *   tour-overlay / tour-spotlight / tour-label-card / tour-step-dot-<i> /
 *   tour-back-btn / tour-next-btn / tour-skip-btn                        — TutorialOverlay + WsTourLabel
 *   connection-overlay                  — ConnectionOverlay (default testId, App.tsx local-disconnect usage)
 *
 * Not asserted (verified absent / not reachable from browser-mode e2e — see report):
 *   - ErrorState (`error-state-root` etc.) — no deliberate crash route exists to trip
 *     MfErrorBoundary from e2e; covered by unit tests. e2e-skip per plan.
 */

import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { waitConnected } from '../helpers/tauri/wait.js';

// ─── §window-states First-run tour ───────────────────────────────────────────

test.describe('§window-states First-run tour', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    // Opt out of the fixture's tour suppression (see fixtures/app-tauri.ts) — these
    // tests need the first-run tour to actually arm, and its addInitScript re-fires
    // on every reload, so a plain removeItem+reload here could never win.
    app = await launchTauriApp({ suppressTour: false });
    // One project, zero chats — exactly the state useFirstRunTour arms in. Both
    // halves matter: no REAL sessions (drafts excluded) makes it a first run,
    // and at least one project is what puts a chat surface on screen at all. On
    // a projectless install the app shows its first-run hero instead, the
    // session rail never mounts, and the tour deliberately waits.
    project = await createTauriProject(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  // The v2 sidebar rebuild briefly dropped the sessions anchor from
  // SessionsNewButton, which made that step unanchorable and let `remeasure`'s
  // auto-skip swallow it. Anchors are asserted step by step in the walk below.
  test('auto-opens ~1.5s after settle on an empty-sessions workspace', async () => {
    const { page } = app;
    // use-first-run-tour.ts SETTLE_MS=1500 — generous timeout for the settle
    // window plus app boot/reload overhead.
    await expect(page.getByTestId('tour-overlay')).toBeVisible({ timeout: 10_000 });
    // A label card AND a measured spotlight — together these prove the tour armed
    // on a step whose anchor it could actually find.
    await expect(page.getByTestId('tour-label-card')).toBeVisible();
    await expect(page.getByTestId('tour-spotlight')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('tour-skip-btn')).toBeVisible();
  });

  // Nine steps, every one of them anchored — that is the whole point of gating
  // the tour on a project existing. The old tour hard-wired two of its four
  // steps to composer anchors this workspace never mounts, counted "of 4"
  // anyway, and hopped 1 → 4. The label now counts the resolved plan, so a step
  // it cannot point at is never counted (unit-covered in steps.test.ts).
  const STEP_TITLES = [
    'Create a project',
    'Start a session',
    'Projects and their sessions',
    'Session details',
    'The workspace',
    'Search anything',
    'Tasks',
    'Automations',
    'Account and workers',
  ];

  test('Next/Back walk all nine steps with no gaps; Done completes the tour', async () => {
    const { page } = app;
    const label = page.getByTestId('tour-label-card');
    const spotlight = page.getByTestId('tour-spotlight');

    // Step 1 — no Back button at the start.
    await expect(label).toContainText('Step 1 of 9');
    await expect(label).toContainText(STEP_TITLES[0]!);
    await expect(page.getByTestId('tour-back-btn')).toHaveCount(0);
    await expect(spotlight).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('tour-next-btn')).toHaveText('Next');
    // Step 1 rings the always-visible Projects header "+", not the filter popover's.
    await expect(async () => {
      const ring = (await spotlight.boundingBox())!;
      const add = (await page.getByTestId('project-add').boundingBox())!;
      expect(add.x).toBeGreaterThanOrEqual(ring.x);
      expect(add.y).toBeGreaterThanOrEqual(ring.y);
      expect(add.x + add.width).toBeLessThanOrEqual(ring.x + ring.width);
      expect(add.y + add.height).toBeLessThanOrEqual(ring.y + ring.height);
    }).toPass({ timeout: 5_000 });

    // Forward through every remaining step; each one must land on its own
    // title AND have a measured spotlight — no silent hops, no card pointing
    // at nothing.
    for (let i = 1; i < STEP_TITLES.length; i++) {
      await page.getByTestId('tour-next-btn').click();
      await expect(label).toContainText(`Step ${i + 1} of 9`, { timeout: 5_000 });
      await expect(label).toContainText(STEP_TITLES[i]!);
      await expect(spotlight).toBeVisible({ timeout: 5_000 });
    }

    // Back retraces the same steps, and disappears on the first.
    for (let i = STEP_TITLES.length - 2; i >= 0; i--) {
      await page.getByTestId('tour-back-btn').click();
      await expect(label).toContainText(`Step ${i + 1} of 9`, { timeout: 5_000 });
      await expect(label).toContainText(STEP_TITLES[i]!);
    }
    await expect(page.getByTestId('tour-back-btn')).toHaveCount(0);

    // Step dots — one per resolved step, and no tenth.
    for (let i = 0; i < STEP_TITLES.length; i++) {
      await expect(page.getByTestId(`tour-step-dot-${i}`)).toHaveCount(1);
    }
    await expect(page.getByTestId(`tour-step-dot-${STEP_TITLES.length}`)).toHaveCount(0);

    // Forward to the last step, where the button becomes Done and ends the tour.
    for (let i = 1; i < STEP_TITLES.length; i++) {
      await page.getByTestId('tour-next-btn').click();
      await expect(label).toContainText(`Step ${i + 1} of 9`, { timeout: 5_000 });
    }
    await expect(page.getByTestId('tour-next-btn')).toHaveText('Done');
    await page.getByTestId('tour-next-btn').click();
    await expect(page.getByTestId('tour-overlay')).toHaveCount(0, { timeout: 5_000 });
  });

  test('Skip dismisses the tour permanently across reload', async () => {
    const { page } = app;

    // Re-arm unconditionally: the walk test above finishes with completed:true in
    // localStorage, and TutorialOverlay then structurally returns null on mount.
    await page.evaluate(() => localStorage.removeItem('mf:tutorial'));
    await page.reload();
    await waitConnected(page);

    await expect(page.getByTestId('tour-overlay')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('tour-skip-btn').click();
    // skip() sets completed:true synchronously — TutorialOverlay unmounts immediately,
    // no timing race.
    await expect(page.getByTestId('tour-overlay')).toHaveCount(0);

    // completed:true is a structural gate (`if (completed) return null`), not a
    // timing race — reload and assert absence immediately, no settle window to wait out.
    await page.reload();
    await waitConnected(page);
    await expect(page.getByTestId('tour-overlay')).toHaveCount(0);
  });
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
