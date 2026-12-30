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
 * Calls in a row fold into one row (T1h), and repeats of one MCP tool into another inside it. Opens every such run on
 * screen, so the calls in it are rows again.
 * Does nothing where no run is folded.
 */
export async function openRuns(page: Page): Promise<void> {
  const folded = page.locator(
    ':is([data-testid^="chat-step-group-"], [data-testid^="chat-step-repeat-"])[data-testid$="-toggle"][aria-expanded="false"]:visible',
  );
  for (let guard = 0; guard < 50 && (await folded.count()) > 0; guard++) await folded.first().click();
}

/** The work rows of the turns on screen, in order. */
export function workRows(scope: Page | Locator): Locator {
  return scope.locator('[data-testid^="chat-work-toggle-"]');
}

const USER = '*[@data-testid="chat-user-message"]';
/** The newest prompt the viewer sent: a queued one waits its turn and opens none yet. */
const SENT = `(//${USER}[not(@data-queued)])[last()]`;

/**
 * The record of the turn the newest sent message opened: the first work row after it and before the next prompt of
 * any kind. A running turn has no record, and the turn before keeps its own, so `.last()` would find the previous
 * turn's row until this one ends; a queued prompt below the turn opens nothing yet.
 */
export function newestTurnWork(page: Page): Locator {
  return page.locator(
    `xpath=(//*[starts-with(@data-testid, "chat-work-toggle-")][count(preceding::${USER}) = count(${SENT}/preceding::${USER}) + 1])[1]`,
  );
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
