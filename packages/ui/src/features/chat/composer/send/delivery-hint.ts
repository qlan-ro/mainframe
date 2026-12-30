/** The words for delivery into running work (C9): what Enter does, and what ⌥ / Alt + Enter does instead. */
import type { EnterWhileRunning } from '@/store/ui-prefs';

/** The work a message meets: the turn, or background agents alone. */
export type BusyWith = 'turn' | 'agents';

const FINISHES = { turn: 'when the agent finishes', agents: 'when the background agents finish' } as const;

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

/** The arrow's name. */
export const deliveryLabel = (mode: EnterWhileRunning, busy: BusyWith) =>
  mode === 'steer' ? 'Send now' : `Send ${FINISHES[busy]}`;

/** What the arrow sends now, then what the other key does. */
export function deliveries(enter: EnterWhileRunning, canSteer: boolean, isMac: boolean, busy: BusyWith): Delivery[] {
  const label = {
    queue: deliveryLabel('queue', busy),
    steer: `Send now, without stopping ${busy === 'turn' ? 'it' : 'them'}`,
  };
  if (!canSteer) return [{ mode: 'queue', label: label.queue, keys: '↵' }];
  const other = otherDelivery(enter);
  return [
    { mode: enter, label: label[enter], keys: '↵' },
    { mode: other, label: label[other], keys: isMac ? '⌥↵' : 'Alt+↵' },
  ];
}

/** The empty field's placeholder while a turn or background agents run. */
export function runningHint(enter: EnterWhileRunning, canSteer: boolean, isMac: boolean, busy: BusyWith): string {
  const words = { queue: `sends ${FINISHES[busy]}`, steer: 'sends now' };
  if (!canSteer) return `Enter ${words.queue}`;
  return `Enter ${words[enter]} · ${alternateEnterLabel(isMac)} ${words[otherDelivery(enter)]}`;
}
