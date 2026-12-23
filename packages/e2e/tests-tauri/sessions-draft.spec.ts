import { test, expect } from '@playwright/test';
import { closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sessionsSidebar, composer } from '../helpers/tauri/page-objects.js';
import {
  pickProjectFromWelcome,
  openProjectlessDraft,
  openUnpickedDraft,
  closeConfigMenu,
  ensureDraftRow,
  fetchProjectChatIds,
  waitForCreatedChat,
  dismissPersistentToasts,
  launchDraftProject,
} from './sessions-draft-helpers.js';

test.describe('§sessions-draft — All view welcome picker + draft row', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let existingChatId: string;

  test.beforeAll(async () => {
    ({ app, project, existingChatId } = await launchDraftProject());
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  // Previously: `sessions-draft-row` never rendered after picking a project
  // in "All" view — `use-draft-row.ts`'s discard-on-navigate-away
  // effect fired on the render where the draft config had just been armed but
  // `mainThreadId` hadn't yet caught up to `newThreadId` (the switch is
  // awaited), wiping the draft it was meant to display. Fixed by the
  // product-bug-fix campaign: a `wasSelectedRef` gate now requires the draft
  // to have genuinely been selected (`mainThreadId === newThreadId` on some
  // earlier render) before treating a mismatch as a real navigate-away.
  test('a draft without a project has a row of its own and no chat', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();

    await openProjectlessDraft(page);

    const draftRow = page.getByTestId('sessions-draft-row');
    await expect(draftRow).toBeVisible({ timeout: 10_000 });
    await expect(draftRow).toHaveAttribute('data-active', 'true');
    // The draft is a distinct synthetic row — no new sessions-row was created.
    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore);
    await expect(draftRow.getByTestId('sessions-row-project-tile')).toHaveText('–');
    await expect(composer(page).input()).toBeVisible({ timeout: 10_000 });
  });

  // Continues from the previous test's draft-row — see the fix note documented on
  // the test above; `ensureDraftRow` re-opens one when this runs as a lone retry.
  test('composer config selectors are usable on the unsent draft', async () => {
    const { page } = app;
    await ensureDraftRow(page);
    await expect(composer(page).input()).toBeVisible({ timeout: 10_000 });

    const modelOptions = page.locator('[data-testid^="composer-model-select-option-"]');
    const modelTrigger = page.getByTestId('composer-model-select');
    await expect(modelTrigger).toBeVisible({ timeout: 10_000 });
    await expect(modelTrigger).toBeEnabled();
    await modelTrigger.click();
    await expect(modelOptions.first()).toBeVisible({ timeout: 5_000 });
    await closeConfigMenu(page, modelOptions);

    const permOption = page.getByTestId('composer-permission-mode-select-option-default');
    const permTrigger = page.getByTestId('composer-permission-mode-select');
    await expect(permTrigger).toBeVisible();
    await expect(permTrigger).toBeEnabled();
    await permTrigger.click();
    await expect(permOption).toBeVisible({ timeout: 5_000 });
    await closeConfigMenu(page, permOption);
  });

  // Needs a draft-row to discard — see the fix note documented on the first test
  // in this describe block.
  test('discarding the draft (✕) clears the row and returns to the previously active session', async () => {
    const { page } = app;
    await ensureDraftRow(page);
    const draftRow = page.getByTestId('sessions-draft-row');

    await draftRow.hover();
    // The ✕ is a SidebarMenuAction — a sibling of the row button, so it is
    // addressed from the page rather than scoped to `draftRow`.
    await page.getByTestId('sessions-draft-row-discard').click();

    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0, { timeout: 10_000 });
    const previousRow = sessionsSidebar(page).row(existingChatId);
    await expect(previousRow).toHaveAttribute('data-active', 'true', { timeout: 10_000 });
  });

  test('first send creates exactly one chat in the picked project (no chat exists before send)', async () => {
    const { page } = app;
    const rowsBefore = await page.getByTestId('sessions-row').count();
    const chatsBefore = await fetchProjectChatIds(project.projectId);

    await openUnpickedDraft(page);
    await pickProjectFromWelcome(page, project.projectId);
    await expect(page.getByTestId('sessions-draft-row')).toBeVisible({ timeout: 10_000 });
    // Still no new sessions-row while the draft is unsent.
    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore);
    // ...and nothing on the daemon either: the chat is created on first send (D3).
    expect(await fetchProjectChatIds(project.projectId)).toHaveLength(chatsBefore.length);

    await composer(page).submit('e2e draft first-send test');

    await expect(page.getByTestId('sessions-row')).toHaveCount(rowsBefore + 1, { timeout: 20_000 });
    await waitForCreatedChat(project.projectId, chatsBefore);
  });

  // Regression (#275, "first message is not visible"): the first send hands the
  // draft off to the canonical remote row — a different thread id. The registry
  // has to alias both ids onto the one controller that holds the optimistic
  // message; keying only by thread id mounted a BLANK second controller whose
  // sole seed was a REST history read.
  //
  // The forced-empty response is not a fake: the daemon persists the user
  // message only AFTER spawning the CLI, so any read issued during a cold spawn
  // legitimately returns an empty transcript. Pinning that losing side makes the
  // race deterministic — before the fix the message vanished on every run.
  test('the first user message stays visible when the history read predates persistence', async () => {
    const { page } = app;

    // GET only. The send itself travels over the WebSocket, so nothing else on this
    // path is faulted today — but pinning the method keeps a future write on
    // `/messages` out of the injection, and `route.continue()` is the honest
    // fallthrough for it.
    await page.route(
      (url) => /^\/api\/chats\/[^/]+\/messages$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { messages: [], transcriptMissing: false } }),
        });
      },
    );

    // No try/finally around the body: `page.unroute` on a page the test timeout
    // already tore down throws, and that throw REPLACED the only report of which
    // step actually hung. This is the last test in the describe and `afterAll`
    // closes the app, so the route cannot leak into anything.
    //
    await openUnpickedDraft(page);
    await pickProjectFromWelcome(page, project.projectId);
    await expect(page.getByTestId('sessions-draft-row')).toBeVisible({ timeout: 10_000 });

    // A failed agent run earlier in this describe parks a persistent error toast
    // over the Send button; clear it before submitting.
    await dismissPersistentToasts(page);
    await composer(page).submit('e2e first-message visibility regression');

    const loaded = page.getByTestId('chat-message-list');
    await expect(loaded).toHaveAttribute('data-loaded-user-count', '1', { timeout: 20_000 });
    await expect(page.getByTestId('sessions-draft-row')).toHaveCount(0, { timeout: 20_000 });
    await page.waitForTimeout(2_000);
    await expect(loaded).toHaveAttribute('data-loaded-user-count', '1');
    const viewport = page.getByTestId('chat-thread-viewport');
    await viewport.hover();
    await page.mouse.wheel(0, -100_000);
    const userMessage = page.getByTestId('chat-user-message');
    await expect(userMessage).toHaveCount(1);
    await expect(userMessage).toContainText('e2e first-message visibility regression');
    await expect(userMessage).toBeInViewport();

    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
