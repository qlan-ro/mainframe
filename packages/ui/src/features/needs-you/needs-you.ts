import type { AutomationInteractionSummary } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../sessions/view-model/session-status';

export type NeedsYouItem =
  | { kind: 'session'; id: string; session: SessionItem }
  | { kind: 'automation'; id: string; interaction: AutomationInteractionSummary };

export const waitingSessions = (sessions: readonly SessionItem[]) =>
  sessions.filter((item) => sessionStatus(item.custom) === 'needs-you');

/** Everything waiting for this person: sessions first, then automations. */
export function needsYou(
  sessions: readonly SessionItem[],
  interactions: readonly AutomationInteractionSummary[],
): NeedsYouItem[] {
  return [
    ...waitingSessions(sessions).map((session) => ({ kind: 'session' as const, id: session.id, session })),
    ...interactions.map((interaction) => ({ kind: 'automation' as const, id: interaction.id, interaction })),
  ];
}
