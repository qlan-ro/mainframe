/**
 * §editor-comments-review — inline gutter comments, submit-review, and the
 * editor right-click context menu (spec #18 of
 * docs/plans/2026-07-03-tauri-e2e-test-plan.md, Cluster C).
 *
 * Source read: features/editor/inline-comments/{use-inline-comments,
 * comment-gutter,use-comment-gutter,comment-gutter-state,comment-gutter-markers,
 * CmEditorWithComments,InlineCommentWidget,use-review-actions,use-send-review,
 * resolve-comment-range}.ts(x), features/editor/context-menu/EditorContextMenu.tsx,
 * features/editor/lsp/references-panel.tsx, features/editor/use-lsp-document.ts,
 * features/editor/EditorTab.tsx, features/chat/messages/{UserMessage,
 * ReviewCommentCard}.tsx, features/chat/view-model/parse-review-comment.ts,
 * lib/editor/format-line-comment.ts, lib/editor/copy-reference.ts,
 * lib/lsp/{index,language-detection}.ts, packages/core/src/lsp/{lsp-registry,
 * lsp-manager}.ts.
 *
 * Distinct from review-panel.spec.ts's "Diff of `file`" producer (the ⌘⇧R
 * Review changes modal, ReviewDiffView.tsx): this spec drives the OTHER
 * producer — the in-editor gutter widget's `useSendReview` → `formatReview`,
 * which emits a "File: `file`" header. Both land on the same
 * `parseReviewComment`/`ReviewCommentCard` renderer (verified: the header
 * regex accepts both prefixes), but the entry points, data model
 * (`useInlineComments`), and CM6 gutter extension are unique to this surface.
 *
 * Gutter interaction: CM6 gutter markers have no testids by design (plan's
 * CM6-internals exception). `comment-gutter-markers.ts`'s `lineMarker`
 * callback renders exactly one marker per visible line: `.cm-comment-gutter-add`
 * (button) for an uncommented line, or `.cm-comment-gutter-marker` (span,
 * "●") for a line with an anchored comment — mutually exclusive, always in
 * document order. The add-button's `visible` flag only toggles a CSS
 * `opacity` (hover affordance) and does NOT gate the click handler, so tests
 * click the button directly without simulating a hover first. Clicking an
 * add-button immediately creates a (possibly empty-text) anchor — CANCEL/
 * ESCAPE close the widget WITHOUT deleting that anchor (`CmEditorWithComments`
 * onClose → closePortal only; no delete path is wired to Cancel/Escape/the
 * widget's `onDelete` prop) — so the ● marker persists even for an abandoned
 * add. This is real, verified behavior (see `onSave`/`onClose` wiring in
 * `use-comment-gutter.tsx` and the widget's Cancel button using `onClose`,
 * not `onDelete`), not a workaround — tests assert it as-is and flag it in
 * the report as a UX quirk worth a design decision, not "fixed" here.
 * CORRECTION: it goes one step further than the marker alone — `text` is a
 * fully-controlled prop (`InlineCommentWidget.tsx`'s `onChange` fires
 * `onTextChange` on every keystroke → `useInlineComments.editComment`
 * commits it immediately, `use-inline-comments.ts:57-59`). There is no
 * separate "draft" buffer anywhere in this data model, so Cancel/Escape don't
 * discard typed TEXT either, only close the widget — reopening the same
 * anchor shows whatever was typed, not empty. The original Cancel/Escape
 * tests below asserted an empty textarea on reopen; fixed to assert the real
 * behavior (text persists) after live verification against source + a failing
 * run.
 *
 * Testid reference (verified against packages/ui/src):
 *   file-tree / file-tree-row-<path> — tree root / row (opens the file)
 *   editor-tab / editor-code       — EditorTab root / CmEditor host
 *   editor-comment-widget          — InlineCommentWidget root. NOTE: the CM6 decoration
 *     host div (`comment-gutter-state.ts`'s `CommentBlockWidget`, class
 *     `cm-comment-widget-host`) ALSO carries this exact testid, and the React portal
 *     content renders nested inside it — so `getByTestId('editor-comment-widget')` is a
 *     Playwright strict-mode violation (2 elements) whenever the widget is open, not "one
 *     open at a time" as originally assumed here. Verified live (both elements confirmed
 *     in the strict-mode error dump: host has class `cm-comment-widget-host`, content has
 *     the widget's real layout classes). Not touchable from this spec (packages/ui);
 *     tests below disambiguate with `:not(.cm-comment-widget-host)` to target the actual
 *     widget content root.
 *   editor-comment-widget-snippet  — quoted code preview inside the widget
 *   editor-comment-widget-input    — the comment textarea
 *   editor-comment-widget-save     — "Add comment" (save) button
 *   editor-comment-widget-cancel   — Cancel button
 *   editor-comment-widget-close    — header "X" close button
 *   editor-submit-review           — SubmitReviewBar root ("{n} comments")
 *   editor-submit-review-btn       — "Submit review (N)" button (disabled until any comment has text)
 *   editor-context-menu            — ContextMenuTrigger wrapper (right-click target)
 *   editor-context-menu-content    — ContextMenuContent root
 *   editor-context-menu-copy       — Copy (selection → clipboard)
 *   editor-context-menu-copy-ref   — Copy reference ("path:line" → clipboard)
 *   editor-context-menu-add-context — Add to message (→ composer code annotation)
 *   editor-context-menu-quote-ref  — Quote reference ("path:line" → composer quote)
 *   editor-context-menu-go-to-def  — Go to definition (disabled unless LSP ready)
 *   editor-context-menu-find-refs  — Find all references (disabled unless LSP ready)
 *   composer-code-tile / composer-note-add / composer-note-input / composer-draft-item-remove
 *                                  — the annotation's tile in the composer, its note, its ×
 *   chat-user-review-comment       — the parsed review-comment message card
 *   chat-user-review-comment-L<n>  — one comment section within that card
 *
 * LSP availability in this e2e environment (traced, not assumed): the Rust
 * daemon ships no bundled servers — `core-rs/crates/mainframe-lsp/src/registry.rs`
 * resolves `typescript-language-server` from the ANALYZED PROJECT's
 * `node_modules/.bin`, a venv, or PATH — so a machine with it on PATH CAN
 * spawn a real server; "unavailable" would still be the wrong blanket
 * conclusion. But `EditorContextMenu`'s `lspAvailable` gate needs BOTH a
 * `providers` object AND `lspConfig.lspReady`, and `useLspDocument` only flips
 * `lspReady` true after a real child-process spawn + WebSocket handshake +
 * `initialize` round-trip completes — no bounded, deterministic window, and
 * typescript-language-server's own package.json declares no `dependencies`
 * (it expects to resolve `typescript` from the analyzed workspace), which our
 * throwaway e2e temp project never has. Rather than gate a real go-to-def/
 * find-references round trip on that spawn (flaky by construction — no
 * `waitForTimeout` workaround makes an external process's cold-start
 * deterministic), the disabled-state assertions here use a `.txt` fixture:
 * `getLspLanguage()` has no entry for `.txt`, so `EditorTab` never constructs
 * a `lspConfig` for it at all — `lspAvailable` is `false` unconditionally,
 * independent of daemon/process timing. See the trailing `test.skip` for the
 * live-path TODO.
 */
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { showFilesTree } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';

// ── Fixture content ─────────────────────────────────────────────────────────
//
// 7 lines, no trailing blank line asserted on (the file is written with a
// trailing '\n' for on-disk hygiene, which CM6 shows as an 8th empty line —
// never targeted by any locator below, so it's harmless).
const FIXTURE_LINES = [
  'export function add(a: number, b: number) {', // line 1
  '  return a + b;', // line 2
  '}', // line 3
  '', // line 4
  'export function subtract(a: number, b: number) {', // line 5
  '  return a - b;', // line 6
  '}', // line 7
];

// Both are typed in with a comment on line 1: a code file is split into tokens and a text file is not.
const TYPED_FILES = ['typed.ts', 'typed.txt'];
const TYPED_TEXT = '// first\n\n// second\n// third\n';

function writeFixture(dir: string): void {
  writeFileSync(path.join(dir, 'review.ts'), FIXTURE_LINES.join('\n') + '\n');
  writeFileSync(path.join(dir, 'readme.txt'), 'Project notes.\nSecond line.\n');
  for (const name of TYPED_FILES) writeFileSync(path.join(dir, name), TYPED_TEXT);
}

// The CM6 decoration host and the React portal content nested inside it share the
// exact same testid (see file-level docstring) — this excludes the host so callers
// get the single actual widget-content element, not a strict-mode-violating pair.
function widgetLocator(page: TauriAppFixture['page']) {
  return page.locator('[data-testid="editor-comment-widget"]:not(.cm-comment-widget-host)');
}

async function openInspectorAndFile(app: TauriAppFixture, fileName: string): Promise<void> {
  const { page } = app;
  // showFilesTree is idempotent — this helper runs more than once against the
  // same long-lived page, and an unconditional toggle click would COLLAPSE an
  // already visible tree.
  await showFilesTree(page);
  await page.getByTestId(`file-tree-row-${fileName}`).click();
  await page.getByTestId('editor-code').waitFor({ timeout: 10_000 });
}

// ─── §editor-comments-review — inline comment gutter (UI-only) ────────────────

test.describe('§editor-comments-review — inline comment gutter', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    writeFixture(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
    // Copy / Copy reference read back via navigator.clipboard.readText().
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openInspectorAndFile(app, 'review.ts');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('clicking an empty gutter line opens the comment widget with the line snippet and an empty input', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    // Line 2 ("  return a + b;") — index 1, 0-based, matching document order.
    await editorCode.locator('.cm-comment-gutter-add').nth(1).click();

    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-snippet')).toContainText('return a + b;');
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('');
  });

  test('typing text and clicking "Add comment" saves the comment and closes the widget, leaving the ● marker', async () => {
    const { page } = app;
    await page.getByTestId('editor-comment-widget-input').fill('Should this handle negative numbers?');
    await page.getByTestId('editor-comment-widget-save').click();

    await expect(widgetLocator(page)).toHaveCount(0);
    const editorCode = page.getByTestId('editor-code');
    await expect(editorCode.locator('.cm-comment-gutter-marker')).toHaveCount(1);
  });

  test('clicking the ● marker reopens the widget pre-filled with the saved text', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    await editorCode.locator('.cm-comment-gutter-marker').nth(0).click();

    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('Should this handle negative numbers?');

    // Close without editing (header X) — leaves the saved comment untouched.
    await page.getByTestId('editor-comment-widget-close').click();
    await expect(widget).toHaveCount(0);
  });

  // CORRECTION (re-verified against source, contradicts the original title):
  // `InlineCommentWidget`'s `text` prop is fully controlled — every keystroke
  // calls `onTextChange` → `useInlineComments.editComment(id, text)`
  // (use-inline-comments.ts:57-59), which commits straight into the comment's
  // stored `text` immediately. There is no separate "draft" buffer and no
  // reset-to-empty anywhere in `onClose`'s wiring (Cancel and the header X both
  // just call `onClose`, per InlineCommentWidget.tsx's close/cancel Buttons) — so Cancel does
  // NOT discard typed text, only closes the widget. Reopening the SAME anchor
  // shows the typed text still there. Renamed + fixed to assert the real,
  // verified behavior instead of the incorrect original assumption.
  test('Cancel closes the widget without saving as a distinct action, but typed text is NOT discarded — the anchor keeps it (no draft buffer exists)', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    // Remaining add-buttons are for lines [1,3,4,5,6,7] in order — index 1 is line 3 ("}").
    await editorCode.locator('.cm-comment-gutter-add').nth(1).click();
    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });

    await page.getByTestId('editor-comment-widget-input').fill('temp draft — should not be saved');
    await page.getByTestId('editor-comment-widget-cancel').click();
    await expect(widget).toHaveCount(0);

    // Two markers now exist (line 2, line 3); the line-3 marker is the second.
    await expect(editorCode.locator('.cm-comment-gutter-marker')).toHaveCount(2);
    await editorCode.locator('.cm-comment-gutter-marker').nth(1).click();
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('temp draft — should not be saved');
    await page.getByTestId('editor-comment-widget-close').click();
    await expect(widget).toHaveCount(0);
  });

  test('Escape behaves the same way Cancel does — closes without saving, keeps the typed text', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    // Remaining add-buttons are for lines [1,4,5,6,7] in order — index 3 is line 6 ("  return a - b;").
    await editorCode.locator('.cm-comment-gutter-add').nth(3).click();
    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });

    await page.getByTestId('editor-comment-widget-input').fill('temp escape draft — should not be saved');
    await page.keyboard.press('Escape');
    await expect(widget).toHaveCount(0);

    // Three markers now exist (lines 2, 3, 6); the line-6 marker is the third.
    await expect(editorCode.locator('.cm-comment-gutter-marker')).toHaveCount(3);
    await editorCode.locator('.cm-comment-gutter-marker').nth(2).click();
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue(
      'temp escape draft — should not be saved',
    );
    await page.getByTestId('editor-comment-widget-close').click();
    await expect(widget).toHaveCount(0);
  });

  test('the submit-review bar shows the total comment count and enables submit once any comment has text', async () => {
    const { page } = app;
    // 3 comments total, all with text (the two "cancelled" drafts above kept
    // their typed text — see the correction note on the Cancel/Escape tests).
    // "Submit review (N)" always shows the TOTAL count (use-comment-gutter.tsx
    // `count={comments.length}`), not the filled count — `filledCount` only
    // gates the enabled/disabled state.
    const bar = page.getByTestId('editor-submit-review');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('3 comments');
    const submitBtn = page.getByTestId('editor-submit-review-btn');
    await expect(submitBtn).toHaveText('Submit review (3)');
    await expect(submitBtn).toBeEnabled();
  });

  test('right-click → Copy copies the selected line text to the clipboard', async () => {
    const { page } = app;
    const firstLine = page.getByTestId('editor-code').locator('.cm-line').first();
    // Triple-click selects the whole line (CM6's native line-select gesture).
    await firstLine.click({ clickCount: 3 });
    await firstLine.click({ button: 'right' });

    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('editor-context-menu-copy').click();

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain('export function add');
  });

  test('right-click → Copy reference writes "path:line (word)" to the clipboard', async () => {
    const { page } = app;
    const line2 = page.getByTestId('editor-code').locator('.cm-line').nth(1);
    // CORRECTION (verified against the installed @codemirror/commands source,
    // node_modules/@codemirror/commands/dist/index.js's `moveByLineBoundary`):
    // CM6's default Home binding (`cursorLineBoundaryBackward`) is "smart
    // home" — on an indented line it moves to the END of the leading
    // whitespace (right before the first word), not literal column 0. Line 2
    // is "  return a + b;", so Home lands the cursor directly adjacent to
    // "return", and `EditorState.wordAt` (used by EditorContextMenu's Copy
    // Reference handler) correctly picks it up — the "(word)" suffix is
    // expected, not a bug. The original test asserted no suffix; fixed after
    // a live failing run + source read disproved that assumption.
    await line2.click();
    await page.keyboard.press('Home');
    await line2.click({ button: 'right' });

    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('editor-context-menu-copy-ref').click();

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe('review.ts:2 (return)');
  });

  test('right-click → Add to message adds the line to the message as a code annotation', async () => {
    const { page } = app;
    const line2 = page.getByTestId('editor-code').locator('.cm-line').nth(1);
    await line2.click();
    await page.keyboard.press('Home');
    await line2.click({ button: 'right' });

    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('editor-context-menu-add-context').click();

    const tile = page.getByTestId('composer-code-tile');
    await expect(tile).toBeVisible({ timeout: 5_000 });
    await expect(tile).toContainText('review.ts:2');

    await tile.getByTestId('composer-note-add').click();
    await page.getByTestId('composer-note-input').fill('Return early here');
    await page.getByTestId('composer-note-input').press('Enter');
    await expect(tile).toContainText('Return early');

    // Clean up so the tile doesn't linger into the next describe's assertions.
    await tile.getByTestId('composer-draft-item-remove').click();
    await expect(tile).toHaveCount(0);
  });

  test('right-click → Quote reference quotes "path:line (word)" in the message', async () => {
    const { page } = app;
    const line2 = page.getByTestId('editor-code').locator('.cm-line').nth(1);
    await line2.click();
    await page.keyboard.press('Home');
    await line2.click({ button: 'right' });

    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('editor-context-menu-quote-ref').click();

    const quote = page.getByTestId('composer-quote-preview');
    await expect(quote).toContainText('review.ts:2 (return)', { timeout: 5_000 });

    // Clean up so the quote doesn't linger into the next describe's assertions.
    await quote.getByTestId('composer-quote-dismiss').click();
    await expect(quote).toHaveCount(0);
  });

  test('Go to definition / Find all references are disabled for a file type with no LSP language mapping', async () => {
    const { page } = app;
    // readme.txt has no getLspLanguage() entry — EditorTab never builds an
    // lspConfig for it, so lspAvailable is false deterministically (not a
    // timing race against a real LSP server spawn — see file-level docstring).
    await openInspectorAndFile(app, 'readme.txt');

    const firstLine = page.getByTestId('editor-code').locator('.cm-line').first();
    await firstLine.click({ button: 'right' });
    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });

    await expect(page.getByTestId('editor-context-menu-go-to-def')).toHaveAttribute('data-disabled');
    await expect(page.getByTestId('editor-context-menu-find-refs')).toHaveAttribute('data-disabled');
    await page.keyboard.press('Escape');
  });

  for (const name of TYPED_FILES) {
    test(`typing in a commented line of ${name} saves only the typed letters`, async () => {
      const { page } = app;
      await openInspectorAndFile(app, name);
      const editorCode = page.getByTestId('editor-code');
      await expect(editorCode.locator('.cm-line').first()).toHaveText('// first');
      await editorCode.locator('.cm-comment-gutter-add').first().click();
      await page.getByTestId('editor-comment-widget-input').fill('Say more here');
      await page.getByTestId('editor-comment-widget-save').click();
      await expect(widgetLocator(page)).toHaveCount(0);

      await editorCode.locator('.cm-line').first().click();
      await page.keyboard.press('End');
      await page.keyboard.type('xyz');
      await page.keyboard.press('ControlOrMeta+s');

      const saved = () => readFileSync(path.join(project.projectPath, name), 'utf8');
      await expect.poll(saved).not.toBe(TYPED_TEXT);
      expect(saved()).toBe(TYPED_TEXT.replace('// first', '// firstxyz'));
    });
  }

  // TODO(app-tauri): a live Go to definition / Find all references happy path
  // needs a fixture project that ships its own node_modules/typescript (so
  // typescript-language-server's workspace-relative `require('typescript')`
  // resolves) PLUS a bounded, reliable readiness signal for the real spawned
  // process (today: poll lspReady/menu-item enabled state with a generous
  // timeout, or add a daemon-side "LSP ready" WS event -- neither exists yet).
  // Until then, a real go-to-def assertion here would be flaky by
  // construction (external process cold-start + no workspace `typescript`).
  test.skip('Go to definition jumps to the symbol and Find all references lists + closes the panel', () => {
    // Not attempted — see TODO above and the file-level docstring's LSP-availability trace.
  });
});

// ─── §editor-comments-review — submit review to chat ───────────────────────────
//
// Posting a review goes through the real runtime.append → controller.sendMessage
// path (useSendReview.ts) — the same one composer send / ReviewPanel comments
// use — so it needs a live chat and, under E2E_MODE=mock, a recording. `thread`
// is reused (content-agnostic replay, matches review-panel.spec.ts's identical
// "comment to chat" scenario); this test never inspects the assistant's reply,
// only that the user turn it produces renders as a ReviewCommentCard.

test.describe('§editor-comments-review — submit review to chat', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);
    writeFixture(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
    await openInspectorAndFile(app, 'review.ts');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('submitting a single-comment review clears the gutter and posts a ReviewCommentCard to the chat', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    // Line 2 ("  return a + b;") — index 1.
    await editorCode.locator('.cm-comment-gutter-add').nth(1).click();
    await page.getByTestId('editor-comment-widget-input').fill('Should this handle negative numbers?');
    await page.getByTestId('editor-comment-widget-save').click();

    const submitBtn = page.getByTestId('editor-submit-review-btn');
    await expect(submitBtn).toHaveText('Submit review (1)');
    await submitBtn.click();

    // handleSubmitReview removes every comment (whether it had text or not) —
    // the bar and the gutter marker both disappear.
    await expect(page.getByTestId('editor-submit-review')).toHaveCount(0);
    await expect(editorCode.locator('.cm-comment-gutter-marker')).toHaveCount(0);

    const card = page.getByTestId('chat-user-review-comment');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText('review.ts');
    const section = page.getByTestId('chat-user-review-comment-L2');
    await expect(section).toBeVisible();
    await expect(section).toContainText('Should this handle negative numbers?');
  });
});
