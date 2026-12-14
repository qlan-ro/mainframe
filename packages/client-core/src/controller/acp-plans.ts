import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { AcpTranscriptStore } from './acp-transcript-store';
import type { ChatStateEvent } from './chat-thread-state';

export function isPlanUpdate(update: SessionUpdate): boolean {
  return update.sessionUpdate === 'plan_update' || update.sessionUpdate === 'plan_removed';
}

/** The plans the published transcript holds, for the thread state. */
export function plansUpdated(store: AcpTranscriptStore): ChatStateEvent {
  return { type: 'plans.updated', plans: store.plans };
}
