/**
 * The search field of Files: names first, then the text inside the files.
 *
 * No agent turn. The fixture files are on disk before the tree first loads.
 *
 *   files-find                  — the search field
 *   files-match-${path}         — a file with the query in its name
 *   files-line-${path}:${line}  — a line that contains it
 *   files-find-folder           — "Only in …", after Find in folder on a folder's row
 *   files-find-everywhere       — its ×
 *   tab-facts                   — "Ln x, Col y" of the open code file
 */
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { showFilesTree } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { WORKSPACE } from '../helpers/tauri/testids.js';

// ── Fixture content ────────────────────────────────────────────────────────────
// Every file is written WITHOUT a trailing newline so its CM6 document has exactly
// as many lines as entries below (no phantom trailing empty line), which keeps the
// hand-traced cursor math below exact.

// Match "zzqneedle" on line 3 (1-based), column 7 (1-based: 0-indexed offset 6).
const ALPHA_TS = [
  'export const alpha = 1;',
  'export const beta = 2;',
  "const zzqneedle = 'first hit';",
  'export const gamma = 3;',
  'export const delta = 4;',
].join('\n');

// Match "zzqneedle" on line 2 (1-based), column 17 (1-based: 0-indexed offset 16).
const BETA_TS = ['export const one = 1;', 'export function zzqneedle() {}'].join('\n');

// Match "uniqmarker" on line 2 (1-based), column 7 (1-based: 0-indexed offset 6).
const GAMMA_TS = ['export const x = 1;', 'const uniqmarker = 42;', 'export const y = 2;'].join('\n');

test.describe('§find-in-files', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    const dir = project.projectPath;

    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src', 'alpha.ts'), ALPHA_TS);
    writeFileSync(path.join(dir, 'src', 'beta.ts'), BETA_TS);
    writeFileSync(path.join(dir, 'src', 'gamma.ts'), GAMMA_TS);
    writeFileSync(path.join(dir, 'outside.ts'), 'const outsidemarker = 1;');

    await createTauriChat(app.page, project.projectId, 'default');

    const { page } = app;
    await showFilesTree(page);
    // Expand src/ once — it stays expanded for every test below (same page, no reload).
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-src').click();
    await page.getByTestId('file-tree-row-src/alpha.ts').waitFor({ timeout: 10_000 });
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('lists names, then lines, and a click on a line opens the file there', async () => {
    const { page } = app;
    const search = page.getByTestId('files-find');
    await search.fill('alpha');
    await expect(page.getByTestId('files-match-src/alpha.ts')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('files-line-src/alpha.ts:1')).toBeVisible();

    await search.fill('zzqneedle');
    await expect(page.getByTestId('files-line-src/beta.ts:2')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('files-line-src/alpha.ts:3').click();
    const strip = page.locator(WORKSPACE.strip);
    await expect(strip.getByRole('tab', { selected: true })).toContainText('alpha.ts', { timeout: 10_000 });
    await expect(page.getByTestId('tab-facts')).toHaveText('src·Ln 3, Col 7', { timeout: 5_000 });
  });

  test('Enter opens the active line from the keyboard', async () => {
    const { page } = app;
    await showFilesTree(page);
    const search = page.getByTestId('files-find');
    await search.fill('uniqmarker');
    await expect(page.getByTestId('files-line-src/gamma.ts:2')).toBeVisible({ timeout: 5_000 });
    await search.press('Enter');
    await expect(page.getByTestId('tab-facts')).toHaveText('src·Ln 2, Col 7', { timeout: 5_000 });
  });

  test('Find in folder limits the field to that folder until its × is pressed', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('files-find').fill('');
    await page.getByTestId('file-tree-row-src').click({ button: 'right' });
    await page.getByTestId('file-tree-find-in-folder').click();
    await expect(page.getByTestId('files-find')).toBeFocused();
    await expect(page.getByTestId('files-find-folder')).toHaveText('Only in src');

    await page.getByTestId('files-find').fill('outsidemarker');
    await expect(page.getByText('No file has this in its name or its text')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('files-find-everywhere').click();
    await expect(page.getByTestId('files-line-outside.ts:1')).toBeVisible({ timeout: 5_000 });
  });
});
