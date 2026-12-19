import { expect, type Locator, type Page } from '@playwright/test';
import { launchTauriApp } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat } from '../helpers/tauri/setup.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { daemonFetch } from '../fixtures/daemon.js';
import { TOAST } from '../helpers/tauri/testids.js';
import { closeMenus } from '../helpers/tauri/menus.js';
import { openProjectFilter } from '../helpers/tauri/projects.js';

function scopeAvatar(page: Page, projectId: string): Locator {
  return page.getByTestId(`sessions-scope-avatar-${projectId}`);
}

/** Scope the Chats sidebar to one project through the Projects filter popover. */
export async function scopeToProject(page: Page, projectId: string): Promise<void> {
  await openProjectFilter(page);
  await scopeAvatar(page, projectId).click();
  await expect(scopeAvatar(page, projectId)).toHaveAttribute('aria-pressed', 'true', { timeout: 5_000 });
  await closeMenus(page);
}

/** Reopen the filter to read whether a project is still in scope. */
export async function expectProjectScoped(page: Page, projectId: string): Promise<void> {
  await openProjectFilter(page);
  await expect(scopeAvatar(page, projectId)).toHaveAttribute('aria-pressed', 'true');
  await closeMenus(page);
}

/**
 * Pick a project on the draft's welcome screen and wait for the dropdown to be
 * GONE, not merely closing.
 *
 * Radix keeps a closing menu's content mounted through its exit animation, and
 * while it lives the modal layer still owns `<html>`'s pointer events — so the
 * very next click (the composer's Send, in every send-from-draft test here) is
 * swallowed and retried until the test's own 60s budget runs out. `toHaveCount(0)`
 * on the menu's testid is the state that says the layer retired; asserting it here
 * (rather than pressing Escape) also keeps a menu that fails to self-close on
 * select a visible failure instead of a silently dismissed one.
 */
export async function pickProjectFromWelcome(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('welcome-project').click({ timeout: 10_000 });
  await page.getByTestId(`welcome-project-${projectId}`).click({ timeout: 10_000 });
  await expect(page.getByTestId('welcome-project-picker')).toHaveCount(0, { timeout: 10_000 });
}

export async function openProjectlessDraft(page: Page): Promise<void> {
  await sessionsSidebar(page).newButton().click({ timeout: 10_000 });
  await expect(page.getByTestId('sessions-welcome')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('welcome-project')).toContainText('No project', { timeout: 10_000 });
}

/**
 * Close an open composer config menu and wait for its layer to retire.
 *
 * One blind `Escape` is not enough, for the same reason `pickProjectFromWelcome`
 * asserts on the menu's absence: while a Radix menu lives it owns `<html>`'s
 * pointer events, so the NEXT trigger's click is swallowed and retried until the
 * test budget runs out — which is how this read in CI, as `<html> intercepts
 * pointer events` against a still-open model menu. Retry the Escape until the
 * options are gone, so a menu that cannot be dismissed fails as itself.
 */
export async function closeConfigMenu(page: Page, options: Locator): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(options).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 15_000, intervals: [250, 500, 1_000] });
}

/**
 * Make sure a draft row is active, creating one if this test did not inherit it.
 *
 * The draft tests below document that they continue from the previous test's
 * draft. That holds on a clean pass and breaks on a RETRY: Playwright re-runs the
 * failed test alone in a fresh worker, so `beforeAll` reseeds the app but the test
 * that opened the draft never runs — turning any first failure in this describe
 * into two.
 */
export async function ensureDraftRow(page: Page): Promise<void> {
  const draftRow = page.getByTestId('sessions-draft-row');
  if ((await draftRow.count()) === 0) {
    await openProjectlessDraft(page);
  }
  await expect(draftRow).toBeVisible({ timeout: 10_000 });
}

/** `GET /api/chats?project=<id>` — the same route `lib/api/chats.ts` `listChats`
 *  uses, rather than the uncovered `/api/projects/:id/chats` parity alias. */
export async function fetchProjectChatIds(projectId: string): Promise<string[]> {
  const res = await daemonFetch(`/api/chats?project=${encodeURIComponent(projectId)}`);
  expect(res.ok).toBe(true);
  const body = (await res.json()) as { data?: { id: string }[] };
  return (body.data ?? []).map((chat) => chat.id);
}

/**
 * Poll the daemon until EXACTLY ONE chat exists in `projectId` that did not exist
 * before, and return its id.
 *
 * The daemon is the authority on "a chat was created": a set-difference over the
 * sidebar's `data-chat-id`s is not. The first send triggers a thread-list reload,
 * the list is windowed, and an `evaluateAll()` taken right after a `toHaveCount`
 * assertion can land mid-remount and come back without the new row — which surfaces
 * only as `expect(undefined).toBeTruthy()`, naming neither the cause nor the
 * contract.
 */
export async function waitForCreatedChat(projectId: string, before: string[]): Promise<string> {
  const known = new Set(before);
  let created: string[] = [];
  await expect
    .poll(
      async () => {
        created = (await fetchProjectChatIds(projectId)).filter((id) => !known.has(id));
        return created.length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  return created[0] as string;
}

/** `createTauriProject` names the project after the temp dir's basename. */
export function baseName(p: string): string {
  const parts = p.split('/');
  return parts[parts.length - 1] as string;
}

// ─── §sessions-draft — "All" view picker + draft row lifecycle ───────────────

/**
 * Dismiss every PERSISTENT toast.
 *
 * `mfToast` gives error and permission toasts `duration: Infinity` plus a close
 * button, and the Toaster sits bottom-right (App.tsx) — exactly where the composer's
 * Send button is. So one failed agent run earlier in a describe leaves a toast parked
 * over Send for the rest of the file: measured as `chat-composer-send` reported
 * "visible, enabled and stable" while the click retried for the full test budget.
 * Auto-dismissing toasts need no help, so the closeable ones are the whole problem.
 */
export async function dismissPersistentToasts(page: Page): Promise<void> {
  const closers = page.locator(`${TOAST.root} ${TOAST.close}`);
  // Retried as a whole: a persistent toast can be raised WHILE this is clearing
  // them (the failed agent run behind the last one keeps erroring), so a single
  // pass can end holding a toast that appeared after its count was taken.
  await expect(async () => {
    for (let remaining = await closers.count(); remaining > 0; remaining--) {
      await closers.first().click();
    }
    await expect(closers).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 20_000, intervals: [250, 500, 1_000] });
}

export async function launchDraftProject() {
  const app = await launchTauriApp({ recordingKey: 'messaging' });
  const project = await createTauriProject(app.page);
  const existingChatId = await createTauriChat(app.page, project.projectId, 'default');
  return { app, project, existingChatId };
}
