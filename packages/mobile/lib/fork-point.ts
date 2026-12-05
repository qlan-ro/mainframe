import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { parseProviderSwitchMarker } from './chat-segments';
import { isTurnForkable } from './turn-settled';

/** Where a fork cuts: immediately before a sent user message, or the whole chat as it stands. */
export type ForkPoint = { kind: 'before'; messageId: string } | { kind: 'current' };

const isSent = (m: DisplayMessage) => !m.metadata?.queued && !m.metadata?.pending;

/** Index of the latest provider-switch divider, or -1 for a chat that never switched. */
function latestDividerIndex(messages: readonly DisplayMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (parseProviderSwitchMarker(messages[i]!.metadata?.providerSwitch)) return i;
  }
  return -1;
}

/**
 * The assistant turns that offer "Fork from here", with where each cuts. A turn
 * forks before the user message that follows it, or the whole chat when it is
 * the last turn and nothing is running; only the last assistant message of a
 * run offers it. Mirrors desktop's availability rules, minus the ones the
 * daemon alone can check (transcript on disk, folder present), which surface
 * as the daemon's own error:
 * - nothing before the chat's first user message to fork from;
 * - a chat that switched providers forks only inside its latest segment, after
 *   that segment's first user message (it carries the handoff);
 * - a following message still queued or sending is not a fork point yet;
 * - a turn cut short (a call still in flight or stopped, text still streaming, or an error row after it)
 *   is not offered, as on desktop, where only a completed turn forks.
 *
 * With `hasEarlier` (a windowed chat whose older history is not loaded) the
 * first loaded user message is not known to be the chat's first, and the
 * latest provider-switch divider may sit above the window. Both checks then
 * defer to the daemon, which refuses an invalid fork with its own error, so
 * the action is offered rather than hidden on a guess (as on desktop).
 */
export function forkPoints(
  messages: readonly DisplayMessage[],
  state: { isWorking: boolean; hasEarlier?: boolean },
): ReadonlyMap<string, ForkPoint> {
  const points = new Map<string, ForkPoint>();
  const firstUserId = state.hasEarlier ? undefined : messages.find((m) => m.type === 'user')?.id;
  const divider = latestDividerIndex(messages);
  const opener = divider < 0 ? undefined : messages.slice(divider + 1).find((m) => m.type === 'user')?.id;

  messages.forEach((message, index) => {
    if (
      message.type !== 'assistant' ||
      !isTurnForkable(message.content, { interrupted: message.metadata?.interrupted === true })
    )
      return;
    for (let j = index + 1; j < messages.length; j++) {
      const next = messages[j]!;
      if (next.type === 'assistant' || next.type === 'error') return;
      if (next.type !== 'user') continue;
      if (!isSent(next) || next.id === firstUserId) return;
      if (divider >= 0 && (j < divider || next.id === opener)) return;
      points.set(message.id, { kind: 'before', messageId: next.id });
      return;
    }
    if (state.isWorking || (divider >= 0 && index < divider)) return;
    points.set(message.id, { kind: 'current' });
  });
  return points;
}
