import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar, composer } from '../helpers/tauri/page-objects.js';
import { expectOnlyProjectShown, openViewMenu, showOnlyProject, unfoldProject } from '../helpers/tauri/projects.js';
import { closeMenus } from '../helpers/tauri/menus.js';
import {
  expectUnpicked,
  pickProjectFromWelcome,
  openUnpickedDraft,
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

  for (const [how, start] of [
    ['New session', (page: Page) => sessionsSidebar(page).newButton().click()],
    ['⌘N', (page: Page) => page.keyboard.press('ControlOrMeta+n')],
  ] as const) {
    test(`${how} asks for a project and leaves the hidden projects hidden`, async () => {
      const { page } = app;
      await showOnlyProject(page, projectA.projectId);

      await start(page);
      await expectUnpicked(page);
      await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0);
      await expectOnlyProjectShown(page, projectA.projectId);

      await openViewMenu(page);
      await page.getByTestId('sidebar-view-show-all').click();
      await closeMenus(page);
      await expect(page.getByTestId('sidebar-projects-tally')).toHaveCount(0);
    });
  }

  test('abandoning a draft in project A does not leak into a second New picking project B', async () => {
    const { page } = app;
    await unfoldProject(page, projectB.projectId);
    const rowsBefore = await page.getByTestId('sessions-row').count();
    const chatsBeforeA = await fetchProjectChatIds(projectA.projectId);
    const chatsBeforeB = await fetchProjectChatIds(projectB.projectId);

    // First New: pick project A. The draft row itself only carries a coloured
    // initial (both e2e projects are `mf-e2e-<hex>`, so the initial cannot tell
    // them apart) — the welcome screen's project chip is what names the draft's
    // project (the chat header it used to share that with is gone, D7).
    const headerProject = page.getByTestId('welcome-project');
    await openUnpickedDraft(page);
    await pickProjectFromWelcome(page, projectA.projectId);
    const draftRow = page.getByTestId('sessions-draft-row');
    await expect(draftRow).toBeVisible({ timeout: 10_000 });
    await expect(headerProject).toContainText(baseName(projectA.projectPath));

    await draftRow.hover();
    await page.getByTestId('sessions-draft-row-discard').click();
    await openUnpickedDraft(page);
    await expect(draftRow).toHaveCount(0);

    // The stale A config must be replaced, not merged.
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

  test('⌘N asks for a project without creating a chat', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();

    await page.keyboard.press('ControlOrMeta+n');

    await expectUnpicked(page);
    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore);
  });

  test('sending from the ⌘N-picked draft creates exactly one chat tied to the picked project', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();
    const chatsBefore = await fetchProjectChatIds(project.projectId);

    await page.keyboard.press('ControlOrMeta+n');
    await expectUnpicked(page);
    await pickProjectFromWelcome(page, project.projectId);
    await composer(page).submit('e2e cmd-n picker test');

    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore + 1, { timeout: 20_000 });
    // "exactly one chat tied to the picked project" is a claim about the daemon, so
    // read it there — see `waitForCreatedChat` for why the sidebar's ids are the
    // wrong source (this test failed with a bare `expect(undefined).toBeTruthy()`
    // from exactly that DOM snapshot).
    await waitForCreatedChat(project.projectId, chatsBefore);
  });
});
