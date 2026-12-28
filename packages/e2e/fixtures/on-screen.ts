import type { Page } from '@playwright/test';

/** The app keeps the last two chats in the page, hidden, behind the open one. */
export const NOT_KEPT = ':not([data-kept-chat="hidden"] *)';

/** Makes `page.getByTestId` skip those hidden chats, whose rows carry the same test ids. */
export function findOnScreen(page: Page): void {
  const everywhere = page.getByTestId.bind(page);
  const onScreen = page.locator(NOT_KEPT);
  page.getByTestId = (testId) => everywhere(testId).and(onScreen);
}
