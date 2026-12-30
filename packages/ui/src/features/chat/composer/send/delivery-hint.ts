/** The words for mid-run delivery (C9): what Enter does, and what ⌥ / Alt + Enter does instead. */
import type { EnterWhileRunning } from '@/store/ui-prefs';

const otherDelivery = (mode: EnterWhileRunning): EnterWhileRunning => (mode === 'steer' ? 'queue' : 'steer');

export function alternateEnterLabel(isMac: boolean): string {
  return isMac ? '⌥ Enter' : 'Alt+Enter';
}

/** The empty field's placeholder while the turn waits on an open request. */
export const WAITING_HINT = 'Answer above · Enter sends when the agent finishes';

export const ASK_SIDE = 'Ask in the side chat';
export const askSideKeys = (isMac: boolean) => (isMac ? '⇧⌘↵' : 'Ctrl+Shift+↵');

export interface Delivery {
  mode: EnterWhileRunning;
  label: string;
  keys: string;
}

/** What the arrow sends now, then what the other key does. */
export function deliveries(enter: EnterWhileRunning, canSteer: boolean, isMac: boolean): Delivery[] {
  const label = { queue: 'Send when the agent finishes', steer: 'Send now, without stopping it' };
  if (!canSteer) return [{ mode: 'queue', label: label.queue, keys: '↵' }];
  const other = otherDelivery(enter);
  return [
    { mode: enter, label: label[enter], keys: '↵' },
    { mode: other, label: label[other], keys: isMac ? '⌥↵' : 'Alt+↵' },
  ];
}

/** The empty field's placeholder while a turn runs. */
export function runningHint(enter: EnterWhileRunning, canSteer: boolean, isMac: boolean): string {
  const words = { queue: 'sends when the agent finishes', steer: 'sends now' };
  if (!canSteer) return 'Enter sends when the agent finishes';
  return `Enter ${words[enter]} · ${alternateEnterLabel(isMac)} ${words[otherDelivery(enter)]}`;
}
