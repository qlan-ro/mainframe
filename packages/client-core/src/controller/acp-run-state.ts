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
  private applied: StateUpdate | null = null;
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
    this.applied = null;
    this.endStop();
  }

  confirm(): void {
    const snapshot = this.pending;
    this.pending = null;
    if (snapshot) this.apply(snapshot);
  }

  /** Drops an armed stop; `land` (a local send) dispatches it first, so the send starts its own run. */
  endStop(land = false): void {
    if (land) this.stop.flush();
    else this.stop.cancel();
  }

  receive(snapshot: RunSnapshot, confirmed: boolean): void {
    if (confirmed) this.apply(snapshot);
    else this.pending = snapshot;
  }

  private apply({ update, replayed, revision }: RunSnapshot): void {
    const previous = this.applied;
    this.applied = update;
    if (previous && foregroundOf(previous) === foregroundOf(update)) {
      // A refused Stop restates the active turn without changing its background work.
      if (!isActiveTurnState(update) || JSON.stringify(previous.background) !== JSON.stringify(update.background))
        return;
    }
    if (isActiveTurnState(update) || !isKnownSessionState(update)) {
      this.endStop();
      const startedAtMs = isActiveTurnState(update) ? update._meta?.['_mainframe.dev']?.startedAtMs : undefined;
      this.host.dispatch({
        type: 'run.started',
        ...(startedAtMs !== undefined && { startedAtMs }),
        ...(update.state === 'requires_action' && { waiting: true }),
        ...(replayed && { replayed }),
      });
    }
    if (isIdleState(update) && revision === this.host.sendRevision?.()) this.stop.scheduleStop();
  }
}

function foregroundOf(update: StateUpdate): string {
  return JSON.stringify({ ...update, background: undefined });
}
