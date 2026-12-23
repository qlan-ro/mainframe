/** The words for mid-run delivery (C9): what Enter does, and what ⌥ / Alt + Enter does instead. */
import type { EnterWhileRunning } from '@/store/ui-prefs';

export const otherDelivery = (mode: EnterWhileRunning): EnterWhileRunning => (mode === 'steer' ? 'queue' : 'steer');

export function alternateEnterLabel(isMac: boolean): string {
  return isMac ? '⌥ Enter' : 'Alt+Enter';
}

/** The empty field's placeholder while the turn waits on an open request. */
export const WAITING_HINT = 'Answer above · Enter to queue a message';

/** The empty field's placeholder while a turn runs. */
export function runningHint(enter: EnterWhileRunning, canSteer: boolean, isMac: boolean): string {
  if (!canSteer) return 'Enter to queue';
  return `Enter to ${enter} · ${alternateEnterLabel(isMac)} to ${otherDelivery(enter)}`;
}
