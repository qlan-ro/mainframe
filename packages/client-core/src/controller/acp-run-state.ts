import { isActiveTurnState, isIdleState, isKnownSessionState, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { RunStopSettle, type RunStopSettleHost } from './acp-run-stop-settle';

type StateUpdate = Extract<SessionUpdate, { sessionUpdate: 'state_update' }>;

export interface RunSnapshot {
  update: StateUpdate;
  replayed: boolean;
  revision: number | undefined;
}

export class AcpRunState {
  private pending: RunSnapshot | null = null;
  private readonly stop: RunStopSettle;

  constructor(private readonly host: RunStopSettleHost & { sendRevision?: () => number }) {
    this.stop = new RunStopSettle(host);
  }

  /** `revision` defaults to now; a replayed state passes the send count from when it arrived. */
  capture(update: StateUpdate, replayed: boolean, revision = this.host.sendRevision?.()): RunSnapshot {
    return { update, replayed, revision };
  }

  reset(): void {
    this.pending = null;
    this.cancelStop();
  }

  confirm(): void {
    const snapshot = this.pending;
    this.pending = null;
    if (snapshot) this.apply(snapshot);
  }

  cancelStop(): void {
    this.stop.cancel();
  }

  receive(snapshot: RunSnapshot, confirmed: boolean): void {
    if (confirmed) this.apply(snapshot);
    else this.pending = snapshot;
  }

  private apply({ update, replayed, revision }: RunSnapshot): void {
    if (isActiveTurnState(update) || !isKnownSessionState(update)) {
      this.cancelStop();
      const startedAtMs = isActiveTurnState(update) ? update._meta?.['_mainframe.dev']?.startedAtMs : undefined;
      this.host.dispatch({
        type: 'run.started',
        ...(startedAtMs !== undefined && { startedAtMs }),
        ...(replayed && { replayed }),
      });
    }
    if (isIdleState(update) && revision === this.host.sendRevision?.()) this.stop.scheduleStop();
  }
}
