import { test, expect } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { composer } from '../helpers/tauri/page-objects.js';
import { waitForDialogScrimsGone } from '../helpers/tauri/menus.js';
import { cancelCreateProjectDialog } from '../helpers/tauri/projects.js';
import { daemonFetch } from '../fixtures/daemon.js';
import { pickProjectFromWelcome, openProjectlessDraft, baseName } from './sessions-draft-helpers.js';

test.describe('§sessions-draft — empty state', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatId: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    chatId = await createTauriChat(app.page, project.projectId, 'default');
    for (const title of ['Keep the retry timer', 'Round the export totals']) {
      const res = await daemonFetch('/api/plugins/todos/todos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: project.projectId, title }),
      });
      expect(res.ok).toBe(true);
    }
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('asks for a project when there is none, and is about the one that is picked', async () => {
    const { page } = app;
    await openProjectlessDraft(page);
    const welcome = page.getByTestId('sessions-welcome');
    await expect(welcome).toContainText('Pick a project below', { timeout: 10_000 });
    await expect(page.getByTestId('sessions-welcome-recent')).toHaveCount(0);

    await pickProjectFromWelcome(page, project.projectId);

    await expect(welcome.getByRole('heading')).toContainText(`What’s next for ${baseName(project.projectPath)}`, {
      timeout: 10_000,
    });
    await expect(page.getByTestId('sessions-welcome-where')).toContainText('Local checkout on');
    await expect(page.getByTestId(`sessions-welcome-session-${chatId}`)).toBeVisible();
    await expect(page.getByTestId('sessions-welcome-task-2')).toContainText('Round the export totals');
  });

  test('follows the branch picker', async () => {
    const { page } = app;
    await page.getByTestId('composer-branch-picker').click();
    await page.getByTestId('composer-branch-new-worktree').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sessions-welcome-where')).toContainText('New worktree from');
  });

  test('a task goes under what was typed, and replaces nothing', async () => {
    const { page } = app;
    const input = composer(page).input();
    await input.fill('Careful with the cache');
    await page.getByTestId('sessions-welcome-task-1').click();
    await expect(input).toHaveValue('Careful with the cache\n\nWork on task #1: Keep the retry timer');
    await expect(input).toBeFocused();
  });

  test('a recent session opens on a click', async () => {
    const { page } = app;
    await page.getByTestId(`sessions-welcome-session-${chatId}`).click();
    await expect(page.getByTestId('sessions-welcome')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator(`[data-mf-chat-id="${chatId}"]`)).toBeVisible({ timeout: 10_000 });
  });
});

// ─── §sessions-draft — FirstRunState (zero projects) ──────────────────────────

test.describe('§sessions-draft — FirstRunState (zero projects)', () => {
  let app: TauriAppFixture;

  test.beforeAll(async () => {
    // Deliberately no createTauriProject — a fresh workspace with zero projects.
    app = await launchTauriApp();
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
  });

  test('a workspace with no projects shows the FirstRunState hero, not the Welcome state', async () => {
    const { page } = app;
    await expect(page.getByTestId('sessions-firstrun')).toBeVisible({ timeout: 15_000 });
    // There is no project to choose, so the welcome screen (and its picker)
    // never renders — the hero owns the whole surface.
    await expect(page.getByTestId('sessions-welcome')).toHaveCount(0);
    await expect(page.getByTestId('welcome-project')).toHaveCount(0);
  });

  test('the "Add project…" CTA opens the name-first create dialog, and the sidebar offers the same', async () => {
    const { page } = app;
    await page.getByTestId('sessions-firstrun-add-project').click();
    await expect(page.getByTestId('project-name')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('directory-picker')).toHaveCount(0);
    await cancelCreateProjectDialog(page);

    await waitForDialogScrimsGone(page);
    await page.getByTestId('project-create-first').click();
    await expect(page.getByTestId('project-name')).toBeVisible({ timeout: 10_000 });
    await cancelCreateProjectDialog(page);
  });
});

// ─── §sessions-draft — zero-session boot lands on the welcome picker ───────
//
// Regression coverage: booting into "All" view with projects>0 but 0 sessions
// used to strand the user on the boot draft with no project resolved (no
// FirstRunState — projects exist — and no way to pick one either). The welcome
// screen IS that way now: the boot draft renders its choose-project state, so
// the workspace never lands on a dead-end surface and no modal layer has to be
// force-opened over the sidebar to rescue it.

test.describe('§sessions-draft — zero-session boot (projects>0, no sessions) lands on the welcome picker', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    // createTauriProject reloads the page after seeding the project via REST —
    // the reload remounts the app fresh, i.e. a "boot" with 1 project, 0 chats.
    project = await createTauriProject(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('boot lands on the welcome project picker, not a projectless dead-end surface', async () => {
    const { page } = app;
    await expect(page.getByTestId('sessions-welcome')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('welcome-project')).toContainText('Choose a project');
    // Unresolved, so nothing to send into and nothing to discard — and projects
    // exist, so this is not the first-run hero either.
    await expect(composer(page).input()).toHaveCount(0);
    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0);
    await expect(page.getByTestId('sessions-firstrun')).toHaveCount(0);

    await pickProjectFromWelcome(page, project.projectId);
    await expect(page.getByTestId('sessions-draft-row')).toBeVisible({ timeout: 10_000 });
    await expect(composer(page).input()).toBeVisible({ timeout: 10_000 });
  });
});
