import { expect, type Locator, type Page } from '@playwright/test';

/** One step of a turn: a row of the transcript, by the tool it stands for. */
export function toolRow(scope: Page | Locator, tool: string): Locator {
  return scope.locator(`[data-tool="${tool}"]`);
}

/** A row's own disclosure. The first one inside: a sub-agent's row holds its steps' too. */
const disclosure = (row: Locator): Locator => row.locator('[aria-expanded]').first();

export async function openRow(row: Locator): Promise<void> {
  const toggle = disclosure(row);
  await toggle.waitFor();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

export async function expectRowClosed(row: Locator): Promise<void> {
  await expect(disclosure(row)).toHaveAttribute('aria-expanded', 'false');
}

/**
 * Calls in a row fold into one row (T1h). Opens every such run on screen, so the calls in it are rows again.
 * Does nothing where no run is folded.
 */
export async function openRuns(page: Page): Promise<void> {
  const folded = page.locator('[data-testid^="chat-step-group-"][data-testid$="-toggle"][aria-expanded="false"]');
  for (let guard = 0; guard < 50 && (await folded.count()) > 0; guard++) await folded.first().click();
}

/** The work rows of the turns on screen, in order. */
export function workRows(page: Page): Locator {
  return page.locator('[data-testid^="chat-work-toggle-"]');
}

/**
 * The record of the turn the newest sent message opened: the first work row after the last message the viewer sent.
 * A running turn has no record, and the turn before keeps its own, so `.last()` would find the previous turn's row
 * until this one ends.
 */
export function newestTurnWork(page: Page): Locator {
  return page
    .locator('xpath=(//*[@data-testid="chat-user-message"])[last()]')
    .locator('xpath=following::*[starts-with(@data-testid, "chat-work-toggle-")][1]');
}

/**
 * Opens a turn's work; a turn folds by itself once it has ended. By default the turn the newest sent message opened;
 * `index` picks a turn's record by its place. A running turn has no record, so this waits for the turn to end.
 */
export async function openWork(page: Page, index = -1): Promise<void> {
  const toggle = index < 0 ? newestTurnWork(page) : workRows(page).nth(index);
  await toggle.waitFor({ timeout: 60_000 });
  // A turn that has just ended is open for a moment more, unless something in it holds it open.
  const state = await toggle.locator('xpath=..').getAttribute('data-work-state');
  if (state !== 'needs-you')
    await expect(toggle)
      .toHaveAttribute('aria-expanded', 'false', { timeout: 2_000 })
      .catch(() => {});
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
