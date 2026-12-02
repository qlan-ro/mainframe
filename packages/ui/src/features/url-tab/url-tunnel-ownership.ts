/**
 * Pure reducers over the URL-tab tunnel-ownership registry (#281, D10, AC12).
 *
 * Every tab that leaves a port is `released`: the daemon counts consumers
 * across clients and stops the tunnel only when its last consumer leaves
 * (#438). The `stop` list is the fallback for a daemon that predates
 * consumers, where this client can only reason about its own tabs:
 * `started: true` means this tab's own POST started the tunnel, `started:
 * false` that it adopted one another tab already owns, and only an owner's
 * release stops a tunnel, and only when no other local consumer remains.
 *
 * A same-port re-register takes `started` verbatim, no OR-merge with the prior
 * value: the claim reducer in `tunnel-claim.ts` is the one source of truth for
 * whether *this* tab currently owns the port, so a stale `true` here would
 * out-live the evidence that justified it — exactly the bug this file exists to
 * prevent (review-fix findings 1+2).
 */

export interface ConsumerRecord {
  port: number;
  started: boolean;
  daemonHttpPort: number;
}

export interface ConsumerState {
  byTab: Record<string, ConsumerRecord>;
}

export const emptyConsumerState: ConsumerState = { byTab: {} };

/** A tab that left a port; the daemon is told to release its consumer. */
export interface ReleasedConsumer {
  tabId: string;
  port: number;
  daemonHttpPort: number;
}

export interface ConsumerChange {
  next: ConsumerState;
  released: ReleasedConsumer[];
  /** Legacy-daemon fallback: the ports this client alone would stop. */
  stop: Array<{ port: number; daemonHttpPort: number }>;
}

export function addConsumer(state: ConsumerState, tabId: string, rec: ConsumerRecord): ConsumerChange {
  const existing = state.byTab[tabId];
  // A retarget to a different port abandons this tab's claim on the old one —
  // release it through the same rule a close uses, so a tunnel never survives
  // orphaned (AC12/D10).
  const base: ConsumerChange =
    existing !== undefined && existing.port !== rec.port
      ? releaseConsumers(state, [tabId])
      : { next: state, released: [], stop: [] };
  return { ...base, next: { byTab: { ...base.next.byTab, [tabId]: rec } } };
}

export function releaseConsumers(state: ConsumerState, tabIds: string[]): ConsumerChange {
  const released: ReleasedConsumer[] = [];
  for (const tabId of tabIds) {
    const rec = state.byTab[tabId];
    if (rec !== undefined) released.push({ tabId, port: rec.port, daemonHttpPort: rec.daemonHttpPort });
  }
  const removed = tabIds.map((id) => state.byTab[id]).filter((rec): rec is ConsumerRecord => rec !== undefined);
  if (removed.length === 0) return { next: state, released: [], stop: [] };

  const byTab = { ...state.byTab };
  for (const id of tabIds) delete byTab[id];

  const remainingPorts = new Set(Object.values(byTab).map((rec) => rec.port));
  const stopPorts = new Set<number>();
  const stop: Array<{ port: number; daemonHttpPort: number }> = [];
  for (const rec of removed) {
    if (rec.started && !remainingPorts.has(rec.port) && !stopPorts.has(rec.port)) {
      stopPorts.add(rec.port);
      stop.push({ port: rec.port, daemonHttpPort: rec.daemonHttpPort });
    }
  }

  return { next: { byTab }, released, stop };
}

export function clearConsumers(state: ConsumerState): ConsumerState {
  if (Object.keys(state.byTab).length === 0) return state;
  return emptyConsumerState;
}
