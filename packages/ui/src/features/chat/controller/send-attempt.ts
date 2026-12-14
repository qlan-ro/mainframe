import { MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';
import { PROMPT_WITHDRAWN } from '@qlan-ro/mainframe-client-core';

/** One send of this window, from its optimistic run to its prompt's answer. */
export interface SendAttempt {
  /** No Stop has begun since it started: its prompt may still be written. */
  readonly live: () => boolean;
  /** The send count once it started its run. */
  readonly revision: number;
}

/** A Stop overtook the send before its prompt was written. It reads as the daemon's Stop withdrawal. */
export class StoppedBeforeWrite extends Error {
  readonly code = PROMPT_WITHDRAWN;
  readonly data = { [MAINFRAME_META_NAMESPACE]: { withdrawn: 'session_cancel' } };

  constructor() {
    super('Stopped before it was sent');
    this.name = 'StoppedBeforeWrite';
  }
}

/** Throws `StoppedBeforeWrite` once a Stop has begun since the attempt started. */
export function assertLive(live: (() => boolean) | undefined): void {
  if (live && !live()) throw new StoppedBeforeWrite();
}
