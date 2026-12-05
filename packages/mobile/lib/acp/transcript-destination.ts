import type { QueuedMessageRef, RevisionCursor } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from './item-accumulator';
import { WHOLE_HISTORY, type HistoryState } from './history';
import type { TranscriptPublication } from './session-types';

export interface Destination {
  accumulator: AcpItemAccumulator;
  queue: QueuedMessageRef[];
  firstSeen: Map<string, string>;
  runState: TranscriptPublication['runState'];
  cursor: string | null;
  /** The daemon's durable `{epoch, revision}` boundary for this content (`revisionCursors` only). */
  revision: RevisionCursor | null;
  /** What the daemon still holds above the oldest item (`windowedHistory` only). */
  history: HistoryState;
}
/** The latest turn ended because the user stopped it. */
export function wasCancelled(destination: Destination): boolean {
  const state = destination.accumulator.latestTurnState;
  return state?.state === 'idle' && state.stopReason === 'cancelled';
}

export function createDestination(strict: boolean): Destination {
  return {
    accumulator: new AcpItemAccumulator({ strictCreation: strict }),
    queue: [],
    firstSeen: new Map(),
    runState: null,
    cursor: null,
    revision: null,
    history: WHOLE_HISTORY,
  };
}
