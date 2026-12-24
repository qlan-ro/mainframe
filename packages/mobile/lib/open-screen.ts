import { router, type Href } from 'expo-router';

/** Long enough for the pushed screen to cover what was tapped. */
const SETTLE_MS = 600;

let last = { target: '', at: 0 };

/** Opens a screen from a row or button. A second tap before the first one's screen is up opens nothing more. */
export function openScreen(href: Href): void {
  const target = JSON.stringify(href);
  const now = Date.now();
  if (target === last.target && now - last.at < SETTLE_MS) return;
  last = { target, at: now };
  router.push(href);
}
