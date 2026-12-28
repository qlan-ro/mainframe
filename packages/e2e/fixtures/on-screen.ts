import type { Locator, Page } from '@playwright/test';

/** The app keeps the last two chats in the page, hidden, behind the open one. */
const NOT_KEPT = ':not([data-kept-chat="hidden"] *)';

/** Makes lookups from the page, and from what they find, skip those chats: their rows match like the open chat's. */
export function findOnScreen(page: Page): void {
  const onScreen = page.locator(NOT_KEPT);
  const skipKept = <T extends Page | Locator>(within: T): T => {
    const { locator, getByTestId, getByText, getByLabel } = within;
    const shown = (found: Locator) => skipKept(found.and(onScreen));
    return Object.assign(within, {
      locator: (...args: Parameters<Page['locator']>) => shown(locator.apply(within, args)),
      getByTestId: (...args: Parameters<Page['getByTestId']>) => shown(getByTestId.apply(within, args)),
      getByText: (...args: Parameters<Page['getByText']>) => shown(getByText.apply(within, args)),
      getByLabel: (...args: Parameters<Page['getByLabel']>) => shown(getByLabel.apply(within, args)),
    });
  };
  skipKept(page);
}
