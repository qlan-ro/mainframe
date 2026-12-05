import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { AcpFacadeClient } from './facade-client';
import type { PendingGate } from './gate';
import type { HistoryState, HistoryView } from './history';

export interface TranscriptPublication {
  messages: DisplayMessage[];
  runState: 'running' | 'idle' | null;
  historyLoaded: boolean;
  /** What the daemon still holds above the oldest message of this transcript. */
  history: HistoryState;
}

export interface ChatSessionSink {
  setMessages(messages: DisplayMessage[]): void;
  setRunState(state: 'running' | 'idle'): void;
  setGate(gate: PendingGate | null): void;
  replayComplete(): void;
  /** The older-history loader's progress (`windowedHistory` only). */
  setHistory(history: HistoryView): void;
  publishTranscript(publication: TranscriptPublication): void;
}

export type ChatSessionClient = Pick<
  AcpFacadeClient,
  | 'mainframeCapabilities'
  | 'connectionGeneration'
  | 'cancelResumeOwner'
  | 'onReplayComplete'
  | 'onCursor'
  | 'onSessionUpdate'
  | 'onPermissionRequest'
  | 'onGateResolved'
  | 'onTranscriptCleared'
  | 'onQueueState'
  | 'onResync'
  | 'onGap'
  | 'prompt'
  | 'cancel'
  | 'resume'
  | 'historyPage'
  | 'historySearch'
  | 'respondPermission'
  | 'detach'
>;
