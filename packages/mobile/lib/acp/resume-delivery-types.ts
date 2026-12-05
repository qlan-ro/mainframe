import type { ResumeSessionResponse } from '@qlan-ro/mainframe-types';

export type ResumeOutcome =
  'complete' | 'aborted' | 'rejected' | 'superseded' | 'disconnected' | 'cancelled' | 'invalid';

export interface ResumeDelivery {
  readonly sessionId: string;
  readonly connectionGeneration: number;
  readonly owner: object;
  readonly replayComplete: boolean;
  readonly replied: boolean;
  readonly discarded: boolean;
  readonly recoveryNeeded: boolean;
}

export interface ResumeObserver {
  owner: object;
  onReply?: (delivery: ResumeDelivery, response: ResumeSessionResponse) => void;
  onSettled?: (delivery: ResumeDelivery, outcome: ResumeOutcome) => void;
}

export interface ResumeDeliveryContext {
  kind: 'replay' | 'discard';
  delivery: ResumeDelivery;
}

export interface DeliveryRouting {
  context: (sessionId: string) => ResumeDeliveryContext | undefined;
  complete: (sessionId: string, aborted: boolean) => ResumeDeliveryContext | undefined;
  invalidCompletion: (params: unknown) => void;
  invalidReplay: (sessionId: string) => void;
  queueComplete: (sessionId: string) => void;
}
