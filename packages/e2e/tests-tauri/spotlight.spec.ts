/**
 * §spotlight — the ⌘K command palette for app-tauri browser mode.
 *
 * Spec: docs/plans/2026-07-03-tauri-e2e-test-plan.md #23 (Cluster D).
 * UI-only surface — no recording needed (no agent turn is ever sent).
 *
 * Source: the render layer is now the v2 palette
 * (packages/ui/src/v2/features/palette/{SpotlightPalette,SpotlightRow}) over the
 * unchanged shared logic (packages/ui/src/features/palette/{palette-modes,
 * palette-commands,use-spotlight-results}).
 *
 * The v2 palette runs on the stock cmdk `Command` engine with
 * `shouldFilter={false}` — the daemon still does the matching, and cmdk only
 * contributes the input, listbox semantics and keyboard navigation the v1 version
 * hand-rolled. Two consequences for this spec:
 *   - a result row is a `CommandItem`, so the active row is marked by cmdk's
 *     `data-selected` ("true"/"false"); the v1 hand-rolled `data-active` is gone;
 *   - the empty state is cmdk's `CommandEmpty`, which the palette testids by
 *     LOAD STATE: `search-palette-loading` while a fetch is in flight, otherwise
 *     `search-palette-empty` (so `search-palette-loading` — previously absent from
 *     source — does exist now).
 *
 * Testid reference (verified against source):
 *   main-toolbar-search                     — toolbar button that opens the palette (click fallback)
 *   search-palette                          — the `Command` root inside CommandDialog
 *   search-palette-input                    — text field
 *   search-palette-mode-chip                — mode chip, only rendered for `>`/`@`/`#`
 *   search-palette-empty / -loading         — CommandEmpty, keyed by load state
 *   search-palette-footer                   — mode buttons
 *   search-palette-file-row-<path>          — default-mode file result
 *   search-palette-session-row-<remoteId>   — default-mode session result
 *   search-palette-command-row-<id>         — `>` command result (ids:
 *                                             review/settings/sidebar/inspector/workspace —
 *                                             the old `files`/`run` ids merged into `workspace`)
 *   search-palette-change-row-<path>        — `#` changed-file result
 *   WORKSPACE.strip / diff-tab              — workspace-surface targets a row selection opens
 *   sessions-row / show-sidebar-button / sidebar-action-new-thread — shell chrome used to
 *                                             observe command effects
 */

import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'fs';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { workspace } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { daemonFetch } from '../fixtures/daemon.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { WORKSPACE } from '../helpers/tauri/testids.js';

/** `renameChat` does not broadcast `chat.updated` — callers must reload to see it. */
async function renameChat(chatId: string, title: string): Promise<void> {
  const res = await daemonFetch(`/api/chats/${chatId}/title`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) throw new Error(`renameChat failed (${res.status}): ${await res.text()}`);
}

/** Open the palette via the deterministic toolbar-click path (⌘K covered separately). */
async function openPalette(page: Page): Promise<void> {
  await page.getByTestId('main-toolbar-search').click();
  await page.getByTestId('search-palette-input').waitFor({ timeout: 10_000 });
}

/** Close the palette if it is still open, so each test starts the next one clean. */
async function closePaletteIfOpen(page: Page): Promise<void> {
  const dialog = page.getByTestId('search-palette');
  if (await dialog.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0, { timeout: 5_000 });
  }
}

// ─── §23 Spotlight palette ─────────────────────────────────────────────────────

test.describe('§spotlight', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatAId: string;
  let chatBId: string;

  const UNIQUE_FILE = 'greeter.ts';
  const DIRTY_FILE = 'notes.md';
  const AMBIGUOUS_FILES = ['widget-alpha.ts', 'widget-beta.ts'];
  const CHAT_A_TITLE = 'Investigate login bug';
  const CHAT_B_TITLE = 'Ship changelog notes';

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);

    writeFileSync(`${project.projectPath}/${UNIQUE_FILE}`, 'export function greet() { return "hi"; }\n');
    for (const f of AMBIGUOUS_FILES) {
      writeFileSync(`${project.projectPath}/${f}`, `export const id = ${JSON.stringify(f)};\n`);
    }
    // Untracked (never committed) → shows up as an "added" change for `#` mode.
    writeFileSync(`${project.projectPath}/${DIRTY_FILE}`, '# notes\n');

    chatAId = await createTauriChat(app.page, project.projectId, 'default');
    chatBId = await createTauriChat(app.page, project.projectId, 'default');
    await renameChat(chatAId, CHAT_A_TITLE);
    await renameChat(chatBId, CHAT_B_TITLE);

    await app.page.reload();
    await waitConnected(app.page);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('main-toolbar-search button opens the palette', async () => {
    const { page } = app;
    await openPalette(page);
    await expect(page.getByTestId('search-palette')).toBeVisible();
    await expect(page.getByTestId('search-palette-input')).toBeFocused({ timeout: 5_000 });
    await closePaletteIfOpen(page);
  });

  test('⌘K opens the palette via the global hotkey', async () => {
    const { page } = app;
    await expect(page.getByTestId('search-palette')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByTestId('search-palette')).toBeVisible({ timeout: 5_000 });
    await closePaletteIfOpen(page);
  });

  test('Esc closes the palette', async () => {
    const { page } = app;
    await openPalette(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
  });

  test('default mode with an empty query lists recent sessions', async () => {
    const { page } = app;
    await openPalette(page);
    await expect(page.getByTestId(`search-palette-session-row-${chatAId}`)).toContainText(CHAT_A_TITLE, {
      timeout: 10_000,
    });
    await expect(page.getByTestId(`search-palette-session-row-${chatBId}`)).toContainText(CHAT_B_TITLE);
    await closePaletteIfOpen(page);
  });

  test('default mode query filters to a matching project file', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('greeter');
    const row = page.getByTestId(`search-palette-file-row-${UNIQUE_FILE}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row).toContainText(UNIQUE_FILE);
    await closePaletteIfOpen(page);
  });

  test('clicking a file row opens it in the workspace', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('greeter');
    const row = page.getByTestId(`search-palette-file-row-${UNIQUE_FILE}`);
    await row.waitFor({ timeout: 10_000 });
    await row.click();

    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    const activeTab = page.locator(WORKSPACE.strip).locator('[role="tab"][aria-selected="true"]');
    await expect(activeTab).toContainText(UNIQUE_FILE, { timeout: 10_000 });
  });

  test('clicking a session row switches the active session', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('login bug');
    const row = page.getByTestId(`search-palette-session-row-${chatAId}`);
    await row.waitFor({ timeout: 10_000 });
    await row.click();

    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    const activeRow = page.locator(`[data-testid="sessions-row"][data-chat-id="${chatAId}"]`);
    await expect(activeRow).toHaveAttribute('data-active', 'true', { timeout: 10_000 });
  });

  // Observed via `show-sidebar-button` (TitleBar, rendered only while the panel
  // is hidden) rather than the sidebar's own contents: the `Sidebar` collapses by
  // animating its width to 0 with `overflow-hidden` and keeps the full-width content
  // mounted inside the clip, so `sidebar-action-new-thread` still has a bounding box
  // and Playwright would never call it hidden.
  test('`>` command mode runs a command (Show or hide the sidebar)', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('>sidebar');
    await expect(page.getByTestId('search-palette-mode-chip')).toHaveText('Commands');

    const commandRow = page.getByTestId('search-palette-command-row-sidebar');
    await expect(commandRow).toContainText('Show or hide the sidebar');
    await commandRow.click();

    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('show-sidebar-button')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('[data-slot="sidebar"]')).toHaveAttribute('data-state', 'collapsed');

    // Its search button went with the sidebar, so the shortcut is the way back in.
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('search-palette-input').fill('>sidebar');
    await page.getByTestId('search-palette-command-row-sidebar').click();
    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('show-sidebar-button')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('sidebar-action-new-thread')).toBeVisible({ timeout: 5_000 });
  });

  test('`@` symbol mode switches the field to symbol search', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('@');
    await expect(page.getByTestId('search-palette-mode-chip')).toHaveText('Symbols');
    await expect(page.getByTestId('search-palette-input')).toHaveAttribute('placeholder', 'Go to symbol…');
    await closePaletteIfOpen(page);
  });

  // TODO(recording/lsp): `@` results come from use-workspace-symbols.ts, which calls
  // lspClientManager.ensureClient/getWorkspaceSymbols over the daemon's `/lsp/:projectId/:language`
  // WS proxy — a real typescript-language-server process. Whether that server starts
  // reliably (and fast enough) under the e2e daemon is unverified; per the shared brief,
  // documenting + skipping rather than asserting against a maybe-flaky LSP boot. See report.
  test('`@` symbol row opens the file at the symbol line (needs a running LSP server)', async () => {
    test.skip(true, 'TODO(app-tauri): needs a verified LSP server under the e2e daemon; see spotlight-report.md');
  });

  test('`#` changes mode row opens the file diff', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('#notes');
    await expect(page.getByTestId('search-palette-mode-chip')).toHaveText('Files');

    const row = page.getByTestId(`search-palette-change-row-${DIRTY_FILE}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.click();

    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    const diffTab = page.getByTestId('diff-tab');
    await expect(diffTab).toBeVisible({ timeout: 10_000 });
    await expect(workspace(page).activeTab()).toContainText(DIRTY_FILE);
  });

  test('↑↓ moves the active row and Enter opens the selected file', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('widget');

    const rows = page.locator('[data-testid^="search-palette-file-row-widget-"]');
    await expect(rows).toHaveCount(2, { timeout: 10_000 });
    // cmdk owns row selection now (`data-selected`); the v1 palette's own
    // isActive/rowRef plumbing and its `data-active` attribute went with it.
    await expect(rows.nth(0)).toHaveAttribute('data-selected', 'true');
    await expect(rows.nth(1)).toHaveAttribute('data-selected', 'false');

    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toHaveAttribute('data-selected', 'true');
    await expect(rows.nth(0)).toHaveAttribute('data-selected', 'false');

    // State the confirm target from the row actually made active by the key
    // press — not from an assumed search-result order.
    const activeTestId = await rows.nth(1).getAttribute('data-testid');
    const expectedFile = activeTestId!.replace('search-palette-file-row-', '');

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('search-palette')).toHaveCount(0, { timeout: 5_000 });
    const activeTab = page.locator(WORKSPACE.strip).locator('[role="tab"][aria-selected="true"]');
    await expect(activeTab).toContainText(expectedFile, { timeout: 10_000 });
  });

  test('unmatched query shows the empty state', async () => {
    const { page } = app;
    await openPalette(page);
    await page.getByTestId('search-palette-input').fill('zzz-no-such-file-or-session-99');
    const empty = page.getByTestId('search-palette-empty');
    await expect(empty).toBeVisible({ timeout: 10_000 });
    await expect(empty).toContainText('No matches');
    await closePaletteIfOpen(page);
  });
});
