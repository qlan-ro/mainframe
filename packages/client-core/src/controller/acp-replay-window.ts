/**
 * The per-attachment FIFO of `session/resume` windows. ACP sends a resume's
 * history, its `replay_complete`, then the current state, all BEFORE the
 * reply, so a window opens when the request goes out and buffers every frame
 * the session receives until the reply settles it. The reply's meta then says
 * what the buffer was: a full replay to build off-screen, a cursor catch-up to
 * apply to the visible transcript, or (state only) live frames.
 *
 * The daemon serializes one session's resumes, so the oldest window is always
 * the one receiving frames. A window aborted on the client (gap, resync,
 * detach) keeps absorbing until its own reply, so a replay it no longer wants
 * never falls through to the visible transcript. It stores none of them: a
 * reply may never come, and the frames would pile up for as long as the chat works.
 */
import type { ReplayCursor, SessionUpdate } from '@qlan-ro/mainframe-types';
import type { TurnRowInfo } from '../acp-turn-rows';

/**
 * Settles `resume()` without the noise of a real failure — a detach,
 * dispose, client rebind, or a gap/resync that superseded this window before
 * its own reply arrived. `FullReplayRetry` treats it as a quiet end.
 */
export class ReplayCancelledError extends Error {
  constructor(message = '[acp-session] replay cancelled') {
    super(message);
    this.name = 'ReplayCancelledError';
  }
}

/** `sendRevision`: the client's send count when the update arrived, so a state it reports never stops a later send's run. */
export type ReplayFrame =
  { readonly update: SessionUpdate; readonly sendRevision?: number } | { readonly row: TurnRowInfo };

export type ReplayWindowStatus = 'open' | 'aborted';

export class ReplayWindow {
  status: ReplayWindowStatus = 'open';
  /** The session's frames since the request went out, in arrival order; `replay_complete` itself is not kept. */
  private held: ReplayFrame[] = [];
  /** Where the latest `turn_rows` snapshot began in `frames`: anything earlier was in flight before the replay. */
  snapshotStart = 0;
  /** The standard `replay_complete` arrived: every frame after it is current state, not history. */
  historyComplete = false;
  /** The request failed on a live connection before its history ended: absorb until `replay_complete`. */
  expired = false;
  readonly promise: Promise<void>;
  private resolveFn!: () => void;
  private rejectFn!: (error: unknown) => void;
  private settled = false;

  constructor(
    /** What the request asked to replay from; `undefined` resumes state only. */
    readonly requested: ReplayCursor | undefined,
    /** The attachment's subscription generation this window opened under. */
    readonly generation: number,
    /** The client's connection generation the request was sent on: a reconnect invalidates it. */
    readonly connectionGeneration: number,
  ) {
    this.promise = new Promise<void>((resolve, reject) => {
      this.resolveFn = resolve;
      this.rejectFn = reject;
    });
    // An abort can settle this before `resume()` awaits it.
    this.promise.catch(() => {});
  }

  get frames(): readonly ReplayFrame[] {
    return this.held;
  }

  /** Keeps a frame until the reply says what it was. A window nobody will publish swallows it instead. */
  hold(frame: ReplayFrame): void {
    if (this.status === 'open') this.held.push(frame);
  }

  get asksForHistory(): boolean {
    return this.requested !== undefined;
  }

  /** Frames a full replay publishes: from the last snapshot start, so in-flight live frames before it never lead. */
  get snapshotFrames(): readonly ReplayFrame[] {
    return this.frames.slice(this.snapshotStart);
  }

  settleResolve(): void {
    if (this.settled) return;
    this.settled = true;
    this.resolveFn();
  }

  settleReject(error: unknown): void {
    if (this.settled) return;
    this.settled = true;
    this.rejectFn(error);
  }

  /** Settles `resume()` at once; the window still absorbs its frames until its own reply. */
  abort(error: unknown): void {
    this.status = 'aborted';
    this.held = [];
    this.snapshotStart = 0;
    this.settleReject(error);
  }
}

/** Windows whose requests are in flight, or expired and still absorbing, oldest first. */
export class ReplayWindowFifo {
  private readonly windows: ReplayWindow[] = [];

  get size(): number {
    return this.windows.length;
  }

  push(window: ReplayWindow): void {
    this.windows.push(window);
  }

  /** The window receiving this session's frames. */
  front(): ReplayWindow | undefined {
    return this.windows[0];
  }

  /** Removes `window` wherever it is; `false` when it already left. */
  remove(window: ReplayWindow): boolean {
    const index = this.windows.indexOf(window);
    if (index < 0) return false;
    this.windows.splice(index, 1);
    return true;
  }

  openWindows(): ReplayWindow[] {
    return this.windows.filter((window) => window.status === 'open');
  }

  /** Expired windows ahead of a new request: its frames would otherwise land in them. */
  dropExpired(): ReplayWindow[] {
    const expired = this.windows.filter((window) => window.expired);
    for (const window of expired) this.remove(window);
    return expired;
  }

  /** Detach / dispose / client rebind: no reply can reach this binding again. */
  drain(): ReplayWindow[] {
    return this.windows.splice(0);
  }

  /** Every window not sent on connection `current`: its reply died with the old socket. */
  drainStale(current: number): ReplayWindow[] {
    const stale = this.windows.filter((window) => window.connectionGeneration !== current);
    for (const window of stale) this.remove(window);
    return stale;
  }
}
