import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { showFilesTree } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { WORKSPACE } from '../helpers/tauri/testids.js';

// Minimal 1x1 red PNG — same known-good fixture as composer.spec.ts's attachment test.
// Raw bytes: 70 (verified) → formatBytes(70) === '0.1 KB'.
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

// 100x50 red rect SVG with explicit viewBox/width/height — raw bytes: 134 → '0.1 KB'.
const FIXTURE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50">' +
  '<rect width="100" height="50" fill="red"/></svg>\n';

// Sortable numeric ("age") + text ("name") columns, 3 rows in a known non-sorted order.
const FIXTURE_CSV = 'name,age\nCharlie,25\nAlice,40\nBob,30\n';

// A minimal (non-compressed, single-page) valid PDF — raw bytes: 201 → '0.2 KB'.
// PdfViewer never parses the PDF; it only wraps the raw bytes into a blob: URL,
// so correctness only requires valid base64-decodable bytes with a .pdf extension.
const FIXTURE_PDF =
  '%PDF-1.1\n' +
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
  '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Resources<<>>>>endobj\n' +
  'trailer<</Root 1 0 R>>\n';

/** Locate a tab pill by its (unique-in-these-fixtures) visible title text. */
function tabByTitle(page: Page, title: string) {
  return page.locator(`${WORKSPACE.strip} [role="tab"]`).filter({ hasText: title });
}

function viewerFooter(page: Page) {
  return page.getByTestId('viewer-shell-status').locator('..');
}

test.describe('§viewers', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);

    // Fixture files — written before the file tree first mounts, so the
    // daemon's initial GET /tree picks them up with no extra reload/refresh.
    writeFileSync(path.join(project.projectPath, 'image.png'), Buffer.from(TINY_PNG_BASE64, 'base64'));
    writeFileSync(path.join(project.projectPath, 'shape.svg'), FIXTURE_SVG);
    writeFileSync(path.join(project.projectPath, 'data.csv'), FIXTURE_CSV);
    writeFileSync(path.join(project.projectPath, 'doc.pdf'), FIXTURE_PDF);
    writeFileSync(path.join(project.projectPath, 'notes.md'), '# Notes\n\nHello world.\n');
    // Binary blob, unknown extension — see the ground-truth finding in the
    // header comment: the "Unsupported" viewer scenario is unreachable via
    // the normal open flow today, but the fixture is still written per the
    // dispatch's "one file of each kind" instruction.
    writeFileSync(path.join(project.projectPath, 'blob.mfbin'), Buffer.from([0, 1, 2, 255, 254, 253, 0x80, 0x81]));

    await createTauriChat(app.page, project.projectId, 'default');

    // The Files tree lives inside the workspace surface — show it once for the suite.
    await showFilesTree(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  // ── Image viewer ─────────────────────────────────────────────────────────

  test('image opens in Fit mode by default with zoom controls available', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-image.png').click();
    await expect(tabByTitle(page, 'image.png')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('viewer-image')).toBeVisible({ timeout: 10_000 });

    await expect(page.getByTestId('viewer-image-fit-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('viewer-image-actual-toggle')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('viewer-image-zoom-in')).toBeEnabled();
    await expect(page.getByTestId('viewer-image-zoom-out')).toBeEnabled();

    await expect(page.getByTestId('viewer-shell-status')).toHaveText('1×1, 0.1 KB, 100%');
  });

  test('switching to 100% enables zoom in/out and updates the displayed zoom level', async () => {
    const { page } = app;
    // image.png is still the active tab from the previous test.
    await expect(tabByTitle(page, 'image.png')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('viewer-image-actual-toggle').click();
    await expect(page.getByTestId('viewer-image-actual-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('viewer-image-fit-toggle')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('viewer-image-zoom-in')).toBeEnabled();
    await expect(page.getByTestId('viewer-image-zoom-out')).toBeEnabled();
    await expect(viewerFooter(page)).toContainText('0.1 KB, 100%');

    await page.getByTestId('viewer-image-zoom-in').click();
    await expect(viewerFooter(page)).toContainText('0.1 KB, 125%');

    await page.getByTestId('viewer-image-zoom-out').click();
    await page.getByTestId('viewer-image-zoom-out').click();
    await expect(viewerFooter(page)).toContainText('0.1 KB, 75%');
  });

  // ── SVG viewer ───────────────────────────────────────────────────────────

  test('svg opens in Preview mode by default; Code toggle shows the raw source', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-shape.svg').click();
    await expect(tabByTitle(page, 'shape.svg')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('viewer-svg')).toBeVisible({ timeout: 10_000 });

    await expect(page.getByTestId('viewer-svg-preview-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('viewer-svg-source-toggle')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('viewer-svg-source')).toHaveCount(0);
    // Preview mode renders the SVG via an <img src="blob:...">.
    await expect(page.locator('[data-testid="viewer-svg"] img[alt="SVG preview"]')).toBeVisible();

    await expect(page.getByTestId('viewer-shell-status')).toContainText('100×50, 0.1 KB');

    await page.getByTestId('viewer-svg-source-toggle').click();
    await expect(page.getByTestId('viewer-svg-source-toggle')).toHaveAttribute('aria-checked', 'true');
    const source = page.getByTestId('viewer-svg-source');
    await expect(source).toBeVisible();
    await expect(source).toContainText('<rect width="100" height="50" fill="red"/>');

    await page.getByTestId('viewer-svg-preview-toggle').click();
    await expect(page.getByTestId('viewer-svg-source')).toHaveCount(0);
  });

  // ── CSV viewer ───────────────────────────────────────────────────────────

  test('csv renders a sortable table with the seeded headers and rows in file order', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-data.csv').click();
    await expect(tabByTitle(page, 'data.csv')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('viewer-csv')).toBeVisible({ timeout: 10_000 });

    await expect(page.getByTestId('viewer-csv-header-name')).toBeVisible();
    await expect(page.getByTestId('viewer-csv-header-age')).toBeVisible();

    const rows = page.locator('[data-testid="viewer-csv"] tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Charlie');
    await expect(rows.nth(1)).toContainText('Alice');
    await expect(rows.nth(2)).toContainText('Bob');

    await expect(page.getByTestId('viewer-shell-status')).toHaveText('3 rows, 2 columns');
  });

  test('filter input narrows rows; an unmatched query shows the empty-filter row', async () => {
    const { page } = app;
    await expect(tabByTitle(page, 'data.csv')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('viewer-filter').click();
    const filterInput = page.getByTestId('viewer-csv-filter');
    await filterInput.fill('Bob');

    const rows = page.locator('[data-testid="viewer-csv"] tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Bob');
    await expect(viewerFooter(page)).toContainText('1 of 3 rows, 2 columns');

    await filterInput.fill('zzznomatch');
    await expect(page.getByTestId('viewer-csv-empty')).toBeVisible();
    await expect(page.getByTestId('viewer-csv-empty')).toContainText('No rows match “zzznomatch”');

    await filterInput.fill('');
    await expect(rows).toHaveCount(3);
  });

  test('clicking a column header cycles sort asc → desc → off', async () => {
    const { page } = app;
    await expect(tabByTitle(page, 'data.csv')).toHaveAttribute('aria-selected', 'true');
    // Filter must be clear from the previous test for these row-order assertions to hold.
    await expect(page.getByTestId('viewer-csv-filter')).toHaveValue('');

    const rows = page.locator('[data-testid="viewer-csv"] tbody tr');
    const ageHeader = page.getByTestId('viewer-csv-header-age');

    // asc: 25 (Charlie), 30 (Bob), 40 (Alice)
    await ageHeader.click();
    await expect(rows.nth(0)).toContainText('Charlie');
    await expect(rows.nth(1)).toContainText('Bob');
    await expect(rows.nth(2)).toContainText('Alice');
    await expect(ageHeader).toContainText('▲');

    // desc: 40 (Alice), 30 (Bob), 25 (Charlie)
    await ageHeader.click();
    await expect(rows.nth(0)).toContainText('Alice');
    await expect(rows.nth(1)).toContainText('Bob');
    await expect(rows.nth(2)).toContainText('Charlie');
    await expect(ageHeader).toContainText('▼');

    // off: back to file order — Charlie, Alice, Bob
    await ageHeader.click();
    await expect(rows.nth(0)).toContainText('Charlie');
    await expect(rows.nth(1)).toContainText('Alice');
    await expect(rows.nth(2)).toContainText('Bob');
    await expect(ageHeader).not.toContainText('▲');
    await expect(ageHeader).not.toContainText('▼');
  });

  // ── PDF viewer ───────────────────────────────────────────────────────────

  test('pdf embed mounts and the open-externally button reflects the local-daemon reality', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-doc.pdf').click();
    await expect(tabByTitle(page, 'doc.pdf')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('viewer-pdf')).toBeVisible({ timeout: 10_000 });

    // Browser-mode Chromium may or may not render the PDF plugin — assert the
    // <embed> element mounts, not that it paints pixels.
    await expect(page.locator('[data-testid="viewer-pdf"] embed[type="application/pdf"]')).toHaveCount(1, {
      timeout: 10_000,
    });

    // The e2e daemon target is local (useDaemonIsLocal() === true) and the
    // active project has a resolvable projectPath, so toFileUrl(path,
    // projectPath) is non-null — PdfViewer's fallback button is only disabled
    // on a null fileUrl (it does not gate on isLocal like UnsupportedViewer
    // does), so it is ENABLED here. Assert state only — never click (it shells
    // out via host.shell.openExternal, Tauri-native and not browser-testable).
    const fallback = page.getByTestId('viewer-pdf-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback).toBeEnabled();

    await expect(page.getByTestId('viewer-shell-status')).toHaveText('0.2 KB');
  });

  // ── Markdown preview (default mode only — toggle is covered by editor.spec.ts) ──

  test('markdown file opens in Preview mode by default', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-notes.md').click();
    await expect(tabByTitle(page, 'notes.md')).toBeVisible({ timeout: 10_000 });

    await expect(page.getByTestId('markdown-mode-preview')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('markdown-preview')).toBeVisible();
    await expect(page.getByTestId('markdown-preview')).toContainText('Hello world.');
    await expect(page.getByTestId('editor-code')).toHaveCount(0);
  });

  // ── ViewerShell chrome — reveal ──────────────────────────────────────────

  test('the viewer shell reveal button highlights the open file in the file tree', async () => {
    const { page } = app;
    await showFilesTree(page);
    await page.getByTestId('file-tree-row-image.png').click();
    await expect(tabByTitle(page, 'image.png')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('viewer-shell')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId('viewer-menu').click();
    await page.getByTestId('viewer-shell-reveal').click();
    const row = page.getByTestId('file-tree-row-image.png');
    await expect(row).toHaveAttribute('data-highlighted', 'true', { timeout: 10_000 });
  });
});
