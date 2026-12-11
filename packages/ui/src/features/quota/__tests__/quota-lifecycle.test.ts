import { expect, it } from 'vitest';
import type { QuotaWindow } from '@qlan-ro/mainframe-types';
import { deriveUsageWindows } from '../quota-format';

const SEEN = 1_752_750_000_000;
const HOUR = 3_600_000;

it.each<[QuotaWindow['kind'], number]>([
  ['session', 5],
  ['weekly', 7 * 24],
  ['weekly-model', 7 * 24],
])('drops a %s window without a reset time %i hours after it was last seen (#255)', (kind, hours) => {
  const window: QuotaWindow = { kind, usedPercent: 10, resetsAt: null };
  const shown = (modelWindow: QuotaWindow, observedAt: number, now: number) =>
    deriveUsageWindows({ claude: { status: 'ok', observedAt, modelWindows: [modelWindow] } }, now).length;
  const end = SEEN + hours * HOUR;
  expect([shown(window, SEEN, end - 1), shown(window, SEEN, end)]).toEqual([1, 0]);

  // A push without data moves the provider's time forward, but not the window's own.
  const own = { ...window, observedAt: SEEN };
  expect([shown(own, SEEN + HOUR, end - 1), shown(own, SEEN + HOUR, end)]).toEqual([1, 0]);
});
