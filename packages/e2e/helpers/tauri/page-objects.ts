import { expect, type Page } from '@playwright/test';
import { openViewMenu } from './projects.js';
import { T, WORKSPACE } from './testids.js';

export function sessionsSidebar(page: Page) {
  const row = (chatId: string) => page.locator(`[data-testid="${T.sessionRow}"][data-chat-id="${chatId}"]`);
  return {
    row,
    /** Picks a session and waits until the chat column shows it. Until then the previous session's composer is there and takes text. */
    async open(chatId: string) {
      await row(chatId).click();
      await page.locator(`[data-chat-column][data-conversation="${chatId}"]`).waitFor({ timeout: 12_000 });
    },
    newButton: () => page.getByTestId(T.sessionsNewButton),
    async openImport() {
      await openViewMenu(page);
      await page.getByTestId('sessions-more-import').click();
    },
    async openArchived() {
      await openViewMenu(page);
      await page.getByTestId('sessions-more-archived').click();
    },
    importProjectOption: (projectId: string) => page.getByTestId(`sessions-import-project-${projectId}`),
  };
}

export function composer(page: Page) {
  return {
    input: () => page.getByTestId(T.composerInput),
    send: () => page.getByTestId(T.composerSend),
    /** The unsent message. The box is a text area, or an editor where bots can be mentioned. */
    async expectText(text: string) {
      const read = (el: HTMLElement) => (el instanceof HTMLTextAreaElement ? el.value : el.innerText.trim());
      await expect.poll(() => this.input().evaluate(read)).toBe(text);
    },
    async type(text: string) {
      await this.input().fill(text);
    },
    async submit(text: string) {
      await this.type(text);
      await this.send().click();
    },
    modelOption: (id: string) => page.getByTestId(`composer-model-select-option-${id}`),
    /** The selected model's effort segment, below the model list. */
    modelEffortOption: (modelId: string, level: string) =>
      page.getByTestId(`composer-model-${modelId}-effort-${level}`),
    permissionModeOption: (id: string) => page.getByTestId(`composer-permission-mode-select-option-${id}`),
  };
}

export function chatThread(page: Page) {
  return {
    root: () => page.getByTestId(T.thread),
    userMessages: () => page.getByTestId(T.userMessage),
    assistantMessages: () => page.getByTestId(T.assistantMessage),
  };
}

/**
 * Idempotent "show the Files tree". The trigger is the workspace strip's own
 * Files button (`workspace-files-open` — the toolbar toggle is gone), which
 * only exists while the workspace surface is lit; light it first if needed.
 * Only clicks when the panel isn't showing — an unconditional click against a
 * long-lived page would close an already visible panel.
 */
export async function showFilesTree(page: Page): Promise<void> {
  if ((await page.getByTestId('workspace-files-panel').count()) === 0) {
    if ((await page.getByTestId('workspace-files-open').count()) === 0) {
      await page.getByTestId('surface-rail-workspace').click();
      await page.getByTestId('workspace-files-open').waitFor({ timeout: 10_000 });
    }
    await page.getByTestId('workspace-files-open').click();
  }
  await page.getByTestId('files-all').click();
  await page.getByTestId('file-tree-root').waitFor({ timeout: 10_000 });
}

export function workspace(page: Page) {
  return {
    root: () => page.getByTestId('workspace-surface'),
    emptyState: () => page.getByTestId('workspace-empty-state'),
    strip: () => page.locator(WORKSPACE.strip),
    panes: () => page.locator(WORKSPACE.pane),
    tabs: () => page.locator(WORKSPACE.tab),
    tab: (title: string) => page.locator(WORKSPACE.tab).filter({ hasText: title }),
    activeTab: () => page.locator(`${WORKSPACE.tab}[aria-selected="true"]`),
    /** Resolve the first pane's opaque id, for the per-pane testids. */
    async firstPaneId(): Promise<string> {
      const testid = await page.locator(WORKSPACE.pane).first().getAttribute('data-testid');
      if (!testid) throw new Error('no workspace pane is mounted');
      return testid.replace('workspace-pane-', '');
    },
    async openAddMenu(): Promise<string> {
      const paneId = await this.firstPaneId();
      await page.getByTestId(`workspace-tab-strip-add-${paneId}`).click();
      await page.getByTestId(`workspace-add-menu-${paneId}`).waitFor({ timeout: 5_000 });
      return paneId;
    },
    /** Open project search from the empty card or the first pane’s + menu. */
    async openFilePicker(): Promise<void> {
      // The title bar's `+` is there either way; with nothing open the card is the
      // affordance the specs mean.
      if ((await page.locator(WORKSPACE.pane).count()) > 0) {
        const paneId = await this.openAddMenu();
        await page.getByTestId(`workspace-pane-search-files-${paneId}`).click();
        return;
      }
      await page.getByTestId('workspace-picker-search-files').click();
    },
  };
}
