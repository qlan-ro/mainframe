import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { showFilesTree } from '../helpers/tauri/page-objects.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';

const FIXTURE_LINES = [
  'export function add(a: number, b: number) {', // line 1
  '  return a + b;', // line 2
  '}', // line 3
  '', // line 4
  'export function subtract(a: number, b: number) {', // line 5
  '  return a - b;', // line 6
  '}', // line 7
];

const TYPED_FILES = ['typed.ts', 'typed.txt'];
const TYPED_TEXT = '// first\n\n// second\n// third\n';

function writeFixture(dir: string): void {
  writeFileSync(path.join(dir, 'review.ts'), FIXTURE_LINES.join('\n') + '\n');
  writeFileSync(path.join(dir, 'readme.txt'), 'Project notes.\nSecond line.\n');
  for (const name of TYPED_FILES) writeFileSync(path.join(dir, name), TYPED_TEXT);
}

function widgetLocator(page: TauriAppFixture['page']) {
  return page.locator('[data-testid="editor-comment-widget"]:not(.cm-comment-widget-host)');
}

async function openInspectorAndFile(app: TauriAppFixture, fileName: string): Promise<void> {
  const { page } = app;
  await showFilesTree(page);
  await page.getByTestId(`file-tree-row-${fileName}`).click();
  await page.getByTestId('editor-code').waitFor({ timeout: 10_000 });
}

test.describe('§editor-comments-review — inline comment gutter', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp();
    project = await createTauriProject(app.page);
    writeFixture(project.projectPath);
    await createTauriChat(app.page, project.projectId, 'default');
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openInspectorAndFile(app, 'review.ts');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('clicking an empty gutter line opens the comment widget with an empty input', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    await editorCode.locator('.cm-comment-gutter-add').nth(1).click();

    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-snippet')).toHaveCount(0);
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('');
  });

  test('typing text and clicking "Add to message" saves the comment and closes the widget, leaving its row', async () => {
    const { page } = app;
    await page.getByTestId('editor-comment-widget-input').fill('Should this handle negative numbers?');
    await page.getByTestId('editor-comment-widget-save').click();

    await expect(widgetLocator(page)).toHaveCount(0);
    const editorCode = page.getByTestId('editor-code');
    await expect(editorCode.locator('[data-testid^="editor-note-row-"]')).toHaveCount(1);
  });

  test('clicking the row reopens the widget pre-filled with the saved text', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    await editorCode.getByRole('button', { name: 'Should this handle negative numbers?' }).click();

    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('Should this handle negative numbers?');

    await page.getByTestId('editor-comment-widget-input').press('Escape');
    await expect(widget).toHaveCount(0);
  });

  test('Escape keeps an unsaved note on another line for the next edit', async () => {
    const { page } = app;
    const editorCode = page.getByTestId('editor-code');
    await editorCode.locator('.cm-comment-gutter-add').nth(4).click();
    const widget = widgetLocator(page);
    await expect(widget).toBeVisible({ timeout: 5_000 });

    await page.getByTestId('editor-comment-widget-input').fill('temp draft — should not be saved');
    await page.getByTestId('editor-comment-widget-input').press('Escape');
    await expect(widget).toHaveCount(0);

    await expect(editorCode.locator('[data-testid^="editor-note-row-"]')).toHaveCount(2);
    await editorCode.getByRole('button', { name: 'temp draft — should not be saved' }).click();
    await expect(widget).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('editor-comment-widget-input')).toHaveValue('temp draft — should not be saved');
    await page.getByTestId('editor-comment-widget-input').press('Escape');
    await expect(widget).toHaveCount(0);
  });

  test('only added notes count toward the message', async () => {
    await expect(app.page.getByTestId('message-comments')).toContainText('1 comment in 1 file');
    await app.page.getByTestId('message-comments').click();
    const added = app.page.getByTestId(/^comment-jump-/);
    await expect(added).toHaveText(/Should this handle negative numbers\?/);
    await added.hover();
    await app.page.getByTestId(/^comment-remove-/).click();
    await expect(app.page.getByTestId('message-comments')).toHaveCount(0);
  });

  test('right-click → Copy copies the selected line text to the clipboard', async () => {
    const { page } = app;
    const firstLine = page.getByTestId('editor-code').locator('.cm-line').first();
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

    await expect(tile.getByTestId('composer-note-input')).toBeFocused();
    await page.getByTestId('composer-note-input').fill('Return early here');
    await page.getByTestId('composer-note-input').press('Enter');
    await expect(tile).toContainText('Return early');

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

    const quote = page.getByTestId('composer-quote-card');
    await expect(quote).toContainText('review.ts:2 (return)', { timeout: 5_000 });

    await page.keyboard.press('Escape');
    await quote.getByTestId('composer-draft-item-remove').click();
    await expect(quote).toHaveCount(0);
  });

  test('Go to definition / Find all references are disabled for a file type with no LSP language mapping', async () => {
    const { page } = app;
    await openInspectorAndFile(app, 'readme.txt');

    const firstLine = page.getByTestId('editor-code').locator('.cm-line').first();
    await firstLine.click({ button: 'right' });
    await expect(page.getByTestId('editor-context-menu-content')).toBeVisible({ timeout: 5_000 });

    await expect(page.getByTestId('editor-context-menu-go-to-def')).toBeDisabled();
    await expect(page.getByTestId('editor-context-menu-find-refs')).toBeDisabled();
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

  test.skip('Go to definition jumps to the symbol and Find all references lists + closes the panel', () => {});
});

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
    await editorCode.locator('.cm-comment-gutter-add').nth(1).click();
    await page.getByTestId('editor-comment-widget-input').fill('Should this handle negative numbers?');
    await page.getByTestId('editor-comment-widget-save').click();

    await expect(page.getByTestId('message-comments')).toContainText('1 comment');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByTestId('message-comments')).toHaveCount(0);
    await expect(editorCode.locator('[data-testid^="editor-note-row-"]')).toHaveCount(0);

    const card = page.getByTestId('chat-user-review-comment');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText('review.ts');
    const section = page.getByTestId('chat-user-review-comment-L2');
    await expect(section).toBeVisible();
    await expect(section).toContainText('Should this handle negative numbers?');
  });
});
