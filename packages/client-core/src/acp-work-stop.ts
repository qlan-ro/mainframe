/**
 * Stops one item of a session's work over ACP v2 and reports how it ended. A `{}` reply to
 * `tool_call/cancel` or `terminal/cancel` only says the daemon accepted the stop, and a child's
 * `session/cancel` is a notification that gets no reply, so the outcome is the item's own end as
 * this connection hears it: its final status, its exit, or the child's `idle`.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { AcpClock } from './acp-runtime';
import type { RpcConnection } from './acp-rpc-connection';
import { AcpWorkTargets, type WorkEnd, type WorkTarget, type WorkTask } from './acp-work-targets';

export type { WorkEnd, WorkTarget, WorkTask } from './acp-work-targets';

/** How long an accepted stop may take to show as the item's end before it counts as unconfirmed. */
export const WORK_STOP_CONFIRM_MS = 10_000;

/** The target ended, withdrew its `cancel`, or belongs to a connection or resume that is gone. */
export class StaleWorkTarget extends Error {
  constructor(readonly target: WorkTarget) {
    super('This work can no longer be stopped here');
    this.name = 'StaleWorkTarget';
  }
}

type Connection = Pick<RpcConnection, 'sendRequest' | 'sendNotification'>;
type UpdateSource = { onSessionUpdate(listener: (sessionId: string, update: SessionUpdate) => void): () => void };

export class AcpWork {
  private readonly targets: AcpWorkTargets;

  /** `sessions` resolves a child to its root through the parents that announced it. */
  constructor(
    updates: UpdateSource,
    sessions: { rootOf(sessionId: string): string },
    private readonly connection: () => Connection,
    private readonly clock: AcpClock,
    private readonly confirmMs = WORK_STOP_CONFIRM_MS,
  ) {
    this.targets = new AcpWorkTargets((sessionId) => sessions.rootOf(sessionId));
    updates.onSessionUpdate((sessionId, update) => this.targets.observe(sessionId, update));
  }

  get version(): number {
    return this.targets.version;
  }

  subscribe = (listener: () => void): (() => void) => this.targets.subscribe(listener);

  targetFor(root: string, task: WorkTask): WorkTarget | undefined {
    return this.targets.targetFor(root, task);
  }

  forget(root: string): void {
    this.targets.forget(root);
  }

  reset(): void {
    this.targets.reset();
  }

  /**
   * Rejects with `StaleWorkTarget`, sending nothing, unless the target is still current, and with
   * the daemon's `RpcError` when it refuses. Resolves once the item's end, or its loss, is known.
   */
  async stop(target: WorkTarget): Promise<WorkEnd> {
    if (!this.targets.current(target)) throw new StaleWorkTarget(target);
    const connection = this.connection();
    let observed: WorkEnd | undefined;
    let settle!: (end: WorkEnd) => void;
    const ended = new Promise<WorkEnd>((resolve) => (settle = resolve));
    // Watched first: the item's end can arrive before the reply that accepted its stop.
    const unwatch = this.targets.onEnd(target, (end) => settle((observed ??= end)));
    try {
      if (target.type === 'subagent') connection.sendNotification('session/cancel', { sessionId: target.sessionId });
      else await connection.sendRequest(...request(target));
    } catch (error) {
      unwatch();
      // A refusal that crossed the item's end, or the connection's, reports what was seen.
      if (observed !== undefined) return observed;
      throw error;
    }
    const expire = this.clock.schedule(() => settle('unconfirmed'), this.confirmMs);
    const end = await ended;
    unwatch();
    expire();
    return end;
  }
}

function request(target: Exclude<WorkTarget, { type: 'subagent' }>): [string, object] {
  if (target.type === 'terminal') {
    return ['terminal/cancel', { sessionId: target.sessionId, terminalId: target.terminalId }];
  }
  return ['tool_call/cancel', { sessionId: target.sessionId, toolCallId: target.toolCallId }];
}
