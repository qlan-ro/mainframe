/**
 * §directory-picker — DirectoryPickerModal (plan spec #25) for app-tauri browser mode.
 *
 * Entry point: the Projects header's "+" (`project-add`) or its filter's "+"
 * (`sessions-scope-add`, features/projects/ProjectTree.tsx) opens the name-first
 * CreateProjectDialog, whose "Add folder" (`project-folder-add`) opens the picker via
 * `pickDirectory({ mode: 'directory' })`. Confirming a directory only lists it in
 * the dialog; nothing reaches the daemon until Create posts `POST /api/projects/named`
 * with the name and folders. The picker sits on top of the open create dialog, so
 * dismissing the picker leaves the dialog behind.
 *
 * The other directory-mode caller, the first-run "Open an existing folder"
 * (features/sessions/use-add-project.ts), registers the folder at once and toasts;
 * it needs a projectless workspace and is covered in window-states.spec.ts.
 * Each describe runs its own daemon and seeds one chat it never reads, so the app
 * boots on a normal chat surface instead of the zero-session welcome draft.
 *
 * Testid reference (features/files/ and features/projects/CreateProjectDialog.tsx):
 *   project-add                          — Projects header "+" (opens CreateProjectDialog)
 *   project-name / project-create / project-cancel — the create dialog's name, submit, cancel
 *   project-folder-add                   — the dialog's "Add folder" (opens the picker)
 *   project-folder-remove-<index>        — one listed folder's detach button
 *   project-home-<projectId>             — the created project's sidebar header
 *   directory-picker[-*]                 — DirectoryPickerModal, PickerTree and RecentDirs;
 *                                          `-row-<path>`, `-recent-<path>` and
 *                                          `-node-empty-<path>` carry the absolute path
 *   dialog-close                         — the stock close button every dialog shares;
 *                                          scope it to the picker root
 *
 * THE DYING DIALOG SCRIM — hence `openCreateProjectDialog` waits for scrims first. A
 * dialog's overlay outlives its content's unmount, so a dialog opened in that window
 * sits under the previous one's fading scrim and every click in it is intercepted.
 */

import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import {
  cancelCreateProjectDialog,
  listTauriProjects,
  openCreateProjectDialog,
  tauriProjectFolders,
} from '../helpers/tauri/projects.js';

/** Open the picker from the open create dialog, once only that dialog's scrim is left. */
async function openPicker(page: Page): Promise<void> {
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(1, { timeout: 5_000 });
  await page.getByTestId('project-folder-add').click();
  await expect(page.getByTestId('directory-picker')).toBeVisible({ timeout: 10_000 });
}

async function goTo(page: Page, dir: string): Promise<void> {
  const input = page.getByTestId('directory-picker-path-input');
  await input.fill(dir);
  await input.press('Enter');
  await expect(input).toHaveValue(dir);
}

// ─── §directory-picker Open, browse, select, confirm ─────────────────────────

test.describe('§directory-picker Open, browse, select, confirm', () => {
  let app: TauriAppFixture;
  // No subfolders — used to exercise the root-level Empty state.
  let projectEmpty: TauriProject;
  // Gets a nested src/lib subfolder — used to exercise expand/select/confirm/recents.
  let projectTree: TauriProject;
  let srcPath: string;
  let libPath: string;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    projectEmpty = await createTauriProject(app.page);
    projectTree = await createTauriProject(app.page);
    srcPath = path.join(projectTree.projectPath, 'src');
    libPath = path.join(srcPath, 'lib');
    mkdirSync(libPath, { recursive: true });
    await createTauriChat(app.page, projectTree.projectId);
  });

  test.afterAll(async () => {
    cleanupTauriProject(projectEmpty);
    cleanupTauriProject(projectTree);
    await closeTauriApp(app);
  });

  test('"Add folder" opens the picker at the home root with the directory-mode title', async () => {
    const { page } = app;
    await openCreateProjectDialog(page);
    await openPicker(page);

    await expect(page.getByText('Select project directory')).toBeVisible();
    await expect(page.getByTestId('directory-picker-path-input')).toHaveValue('~');
  });

  test("pasting the temp project's absolute path re-seeds the tree there", async () => {
    const { page } = app;
    await goTo(page, projectTree.projectPath);
    await expect(page.getByTestId(`directory-picker-row-${srcPath}`)).toBeVisible({ timeout: 10_000 });
  });

  test('clicking a directory row expands it, lazy-loads its child, and selects it', async () => {
    const { page } = app;
    await page.getByTestId(`directory-picker-row-${srcPath}`).click();

    await expect(page.getByTestId(`directory-picker-row-${libPath}`)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('directory-picker-confirm')).toBeEnabled();
    await expect(page.getByTestId('directory-picker-selected-path')).toHaveText(srcPath);
  });

  test('expanding the empty nested directory shows the per-node Empty state', async () => {
    const { page } = app;
    await page.getByTestId(`directory-picker-row-${libPath}`).click();

    const nodeEmpty = page.getByTestId(`directory-picker-node-empty-${libPath}`);
    await expect(nodeEmpty).toBeVisible({ timeout: 10_000 });
    await expect(nodeEmpty).toHaveText('Empty');
  });

  test('navigating to a directory with no subfolders shows the root Empty state', async () => {
    const { page } = app;
    await goTo(page, projectEmpty.projectPath);

    const rootEmpty = page.getByTestId('directory-picker-empty');
    await expect(rootEmpty).toBeVisible({ timeout: 10_000 });
    await expect(rootEmpty).toHaveText('This folder is empty.');
  });

  test('Cancel returns to the create dialog with no folder listed', async () => {
    const { page } = app;
    await page.getByTestId('directory-picker-cancel').click();

    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('project-name')).toBeVisible();
    await expect(page.getByTestId('project-folder-remove-0')).toHaveCount(0);
    await cancelCreateProjectDialog(page);
  });

  test('a confirmed folder is only listed until Create registers the named project with it', async () => {
    const { page } = app;
    const before = await listTauriProjects();
    await openCreateProjectDialog(page);
    await page.getByTestId('project-name').fill('Picker E2E');
    await openPicker(page);
    await goTo(page, projectTree.projectPath);
    await page.getByTestId(`directory-picker-row-${srcPath}`).click();
    await expect(page.getByTestId('directory-picker-confirm')).toBeEnabled();

    await page.getByTestId('directory-picker-confirm').click();

    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('project-folder-remove-0')).toHaveAttribute('aria-label', `Detach ${srcPath}`);
    expect(await listTauriProjects()).toHaveLength(before.length);

    await page.getByTestId('project-create').click();

    await expect(page.getByTestId('project-name')).toHaveCount(0, { timeout: 10_000 });
    const created = (await listTauriProjects()).find((p) => !before.some((b) => b.id === p.id));
    expect(created?.name).toBe('Picker E2E');
    expect(await tauriProjectFolders(created!.id)).toEqual([srcPath]);
    await expect(page.getByTestId(`project-home-${created!.id}`)).toContainText('Picker E2E', { timeout: 10_000 });
  });

  test('a Recent row re-picks a folder in one click, and a repeat pick is listed once', async () => {
    const { page } = app;
    const before = await listTauriProjects();
    await openCreateProjectDialog(page);
    await openPicker(page);
    await expect(page.getByTestId('directory-picker-recent')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId(`directory-picker-recent-${srcPath}`).click();

    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('project-folder-remove-0')).toHaveAttribute('aria-label', `Detach ${srcPath}`);

    await openPicker(page);
    await page.getByTestId(`directory-picker-recent-${srcPath}`).click();
    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('project-folder-remove-0')).toBeVisible();
    await expect(page.getByTestId('project-folder-remove-1')).toHaveCount(0);

    await cancelCreateProjectDialog(page);
    expect(await listTauriProjects()).toHaveLength(before.length);
  });
});

// ─── §directory-picker Path-crumb edge cases + dismiss ────────────────────────

test.describe('§directory-picker Path-crumb edge cases + dismiss', () => {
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

  test.beforeEach(async () => {
    await openCreateProjectDialog(app.page);
    await openPicker(app.page);
  });

  test.afterEach(async () => {
    await cancelCreateProjectDialog(app.page);
  });

  test('an unreachable path shows an inline load error, not stale rows', async () => {
    const { page } = app;
    const input = page.getByTestId('directory-picker-path-input');
    await input.fill('/definitely/not/a/real/path/xyz-e2e');
    await input.press('Enter');

    const error = page.getByTestId('directory-picker-error');
    await expect(error).toBeVisible({ timeout: 10_000 });
    await expect(error).toContainText("Couldn't open");

    await page.getByTestId('directory-picker-cancel').click();
    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
  });

  // Radix's capture-phase Escape once closed the dialog before PathCrumbInput could
  // revert its draft; Escape must revert in place and leave the picker open.
  test('Escape reverts an edited crumb draft without closing the picker', async () => {
    const { page } = app;
    const input = page.getByTestId('directory-picker-path-input');
    await expect(input).toHaveValue('~', { timeout: 10_000 });

    await input.fill('/some/edited/draft');
    await expect(input).toHaveValue('/some/edited/draft');

    await page.keyboard.press('Escape');

    await expect(input).toHaveValue('~');
    await expect(page.getByTestId('directory-picker')).toBeVisible();

    await page.getByTestId('directory-picker-cancel').click();
    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
  });

  test('Escape with an unedited crumb closes only the picker, not the create dialog', async () => {
    const { page } = app;
    await expect(page.getByTestId('directory-picker-path-input')).toHaveValue('~', { timeout: 10_000 });
    const picker = page.getByTestId('directory-picker');
    // The key does nothing in the instant the picker opens, and never reaches the dialog under it.
    await expect(async () => {
      if (await picker.count()) await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0, { timeout: 1_000 });
    }).toPass({ timeout: 5_000 });
    await expect(page.getByTestId('project-name')).toBeVisible();
  });

  test('the built-in Close button dismisses the picker without listing a folder', async () => {
    const { page } = app;
    await page.getByTestId('directory-picker').getByTestId('dialog-close').click();

    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('project-folder-remove-0')).toHaveCount(0);
  });

  test('shows a loading indicator while a browse request is in flight', async () => {
    const { page } = app;
    // Let the initial home-root browse settle before delaying the next one.
    await expect(page.getByTestId('directory-picker-loading')).toHaveCount(0, { timeout: 15_000 });

    await page.route('**/api/filesystem/browse*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });

    const input = page.getByTestId('directory-picker-path-input');
    await input.fill(project.projectPath);
    await input.press('Enter');

    await expect(page.getByTestId('directory-picker-loading')).toBeVisible({ timeout: 2_000 });
    await expect(page.getByTestId('directory-picker-loading')).toHaveCount(0, { timeout: 10_000 });

    await page.unroute('**/api/filesystem/browse*');
    await page.getByTestId('directory-picker-cancel').click();
    await expect(page.getByTestId('directory-picker')).toHaveCount(0, { timeout: 5_000 });
  });
});
