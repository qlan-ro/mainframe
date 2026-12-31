import type { Page } from '../../../packages/e2e/node_modules/@playwright/test/index.mjs';

const QUIET_MS = 600;
const LIMIT_MS = 5_000;

/** Waits until the window, its focus and what the pointer is over stop changing. A state that never rests is read at the limit. */
export async function settled(page: Page): Promise<void> {
  const look = () =>
    page.evaluate(() => {
      const marked = [...document.querySelectorAll(':hover, :focus-within')].map((el) => el.tagName + el.className);
      return document.body.innerHTML + marked.join();
    });
  const deadline = Date.now() + LIMIT_MS;
  let seen = await look();
  let since = Date.now();
  while (Date.now() - since < QUIET_MS && Date.now() < deadline) {
    await page.waitForTimeout(100);
    const now = await look();
    if (now === seen) continue;
    seen = now;
    since = Date.now();
  }
}
