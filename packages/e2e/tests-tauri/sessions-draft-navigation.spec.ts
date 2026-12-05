import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar, composer } from '../helpers/tauri/page-objects.js';
import {
  scopeAvatar,
  pickProjectFromWelcome,
  openProjectlessDraft,
  fetchProjectChatIds,
  waitForCreatedChat,
  baseName,
  launchDraftProject,
} from './sessions-draft-helpers.js';

test.describe('§sessions-draft — selected-project skip + no leak across New cycles', () => {
  let app: TauriAppFixture;
  let projectA: TauriProject;
  let projectB: TauriProject;

  test.beforeAll(async () => {
    // The no-leak test sends a real message — see the recordingKey note on the
    // describe above.
    app = await launchTauriApp({ recordingKey: 'messaging' });
    projectA = await createTauriProject(app.page);
    projectB = await createTauriProject(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(projectA);
    cleanupTauriProject(projectB);
    await closeTauriApp(app);
  });

  // FIXED (commit 3368d065): discard (✕) never cleared the draft row when a
  // project filter was active. `use-draft-row.ts`'s `onDiscard` now marks
  // the draft in a discarded-drafts suppression set before resetting, so the
  // row clears reliably under an active project filter.
  test('New preserves a selected project scope and opens No project', async () => {
    const { page } = app;
    const sidebar = sessionsSidebar(page);

    await scopeAvatar(page, projectA.projectId).click();
    await expect(scopeAvatar(page, projectA.projectId)).toHaveAttribute('aria-pressed', 'true', {
      timeout: 5_000,
    });

    await sidebar.newButton().click();

    const draftRow = page.getByTestId('sessions-draft-row');
    await expect(draftRow).toBeVisible({ timeout: 10_000 });
    await expect(scopeAvatar(page, projectA.projectId)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('welcome-project')).toContainText('No project');
    await expect(composer(page).input()).toBeVisible({ timeout: 10_000 });
    await expect(draftRow.getByTestId('sessions-row-project-tile')).toHaveText('–');

    await draftRow.hover();
    await page.getByTestId('sessions-draft-row-discard').click();
    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0, { timeout: 10_000 });
    await expect(scopeAvatar(page, projectA.projectId)).toHaveAttribute('aria-pressed', 'true');
  });

  test('abandoning a draft in project A does not leak into a second New picking project B', async () => {
    const { page } = app;
    // Guarantee "All" view.
    await expect(page.getByTestId('sidebar-action-new-thread')).toBeVisible();

    const rowsBefore = await page.getByTestId('sessions-row').count();
    const chatsBeforeA = await fetchProjectChatIds(projectA.projectId);
    const chatsBeforeB = await fetchProjectChatIds(projectB.projectId);

    // First New: pick project A. The draft row itself only carries a coloured
    // initial (both e2e projects are `mf-e2e-<hex>`, so the initial cannot tell
    // them apart) — the welcome screen's project chip is what names the draft's
    // project (the chat header it used to share that with is gone, D7).
    const headerProject = page.getByTestId('welcome-project');
    await openProjectlessDraft(page);
    await pickProjectFromWelcome(page, projectA.projectId);
    const draftRow = page.getByTestId('sessions-draft-row');
    await expect(draftRow).toBeVisible({ timeout: 10_000 });
    await expect(headerProject).toContainText(baseName(projectA.projectPath));

    await openProjectlessDraft(page);
    await expect(draftRow).toBeVisible({ timeout: 10_000 });

    // Retarget through the welcome chip's own picker — the stale A config
    // must be fully replaced, not merged.
    await pickProjectFromWelcome(page, projectB.projectId);
    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(1);
    await expect(headerProject).toContainText(baseName(projectB.projectPath), { timeout: 10_000 });
    await expect(headerProject).not.toContainText(baseName(projectA.projectPath));

    // Commit it and verify on the daemon side: the created chat belongs to B, not A.
    await composer(page).submit('e2e no-leak regression test');
    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore + 1, { timeout: 20_000 });
    await waitForCreatedChat(projectB.projectId, chatsBeforeB);
    // The abandoned A draft left nothing behind on the daemon.
    expect(await fetchProjectChatIds(projectA.projectId)).toHaveLength(chatsBeforeA.length);
  });
});

// ─── §sessions-draft — ⌘N takes the same one-click path as the "+" ─────────
//
test.describe('§sessions-draft — ⌘N takes the same one-click path as "+"', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    ({ app, project } = await launchDraftProject());
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('⌘N opens No project without creating a chat', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();
    // Guarantee "All" view (no project selected) — the scope strip's own
    // summary reads "All projects" when the scope is empty.
    await expect(sessionsSidebar(page).scopeLabel()).toHaveText('All projects');

    await page.keyboard.press('ControlOrMeta+n');

    await expect(page.getByTestId('sessions-welcome')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('welcome-project')).toContainText('No project', { timeout: 10_000 });
    await expect(composer(page).input()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('sessions-draft-row')).toBeVisible({ timeout: 10_000 });
    // Still no new chat created — the draft is unsent.
    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore);
  });

  test('sending from the ⌘N-picked draft creates exactly one chat tied to the picked project', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();
    const chatsBefore = await fetchProjectChatIds(project.projectId);

    // Continues from the previous test's ⌘N-picked draft.
    await expect(page.getByTestId('sessions-draft-row')).toBeVisible({ timeout: 10_000 });
    await pickProjectFromWelcome(page, project.projectId);
    await composer(page).submit('e2e cmd-n picker test');

    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore + 1, { timeout: 20_000 });
    // "exactly one chat tied to the picked project" is a claim about the daemon, so
    // read it there — see `waitForCreatedChat` for why the sidebar's ids are the
    // wrong source (this test failed with a bare `expect(undefined).toBeTruthy()`
    // from exactly that DOM snapshot).
    await waitForCreatedChat(project.projectId, chatsBefore);
  });

  test('⌘N preserves a selected project scope and opens No project', async () => {
    const { page } = app;

    await scopeAvatar(page, project.projectId).click();
    await expect(scopeAvatar(page, project.projectId)).toHaveAttribute('aria-pressed', 'true', {
      timeout: 5_000,
    });

    await page.keyboard.press('ControlOrMeta+n');

    const draftRow = page.getByTestId('sessions-draft-row');
    await expect(draftRow).toBeVisible({ timeout: 10_000 });
    await expect(scopeAvatar(page, project.projectId)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('welcome-project')).toContainText('No project');

    await draftRow.hover();
    await page.getByTestId('sessions-draft-row-discard').click();
    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0, { timeout: 10_000 });
    await expect(scopeAvatar(page, project.projectId)).toHaveAttribute('aria-pressed', 'true');
  });
});
