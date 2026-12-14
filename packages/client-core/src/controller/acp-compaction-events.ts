/**
 * The thread event a live `compaction_update` causes. Replayed compactions cause none: after a
 * resume's reply the daemon restates the one still running as a live frame.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { AcpItemAccumulator } from '../transcript/view-model/acp-item-accumulator';
import { entityKey } from '../transcript/view-model/entity-key';
import type { ChatStateEvent } from './chat-thread-state';

/** Read before `update` applies: a compaction counts once, however often its completion repeats. */
export function liveCompactionEvent(accumulator: AcpItemAccumulator, update: SessionUpdate): ChatStateEvent | null {
  if (update.sessionUpdate !== 'compaction_update' || update.status === undefined) return null;
  const status = update.status ?? 'in_progress';
  if (status === 'in_progress') return { type: 'compact.started' };
  if (status !== 'completed') return { type: 'compact.reset' };
  const prior = accumulator.get(entityKey('compaction', update.compactionId));
  return prior?.kind === 'compaction' && prior.status === 'completed' ? null : { type: 'compact.done' };
}
