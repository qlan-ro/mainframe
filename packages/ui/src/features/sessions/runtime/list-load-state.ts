/**
 * Did `adapter.list()` ever come back for this daemon connection?
 *
 * Nothing in the aui thread-list state answers that: `isLoading` goes false on
 * the failure path too, and a `custom`-carrying entry can also be injected by
 * `adapter.fetch()` when a deep-link switches to a thread the failed list never
 * returned. Session-tab hydration needs the real answer — restoring against a
 * list that never loaded drops every persisted tab and then overwrites the
 * payload with the survivors (#312).
 *
 * `loaded` latches once and stays latched; a daemon switch or webview reload starts a fresh run.
 * `failed` is about the latest request only: what is on screen may be out of date.
 * `pending` says that request is still out, so `failed` still speaks for an older one.
 */
import { create } from 'zustand';
import { sessionRows } from './session-rows';

interface SessionListLoadState {
  limit: number;
  more: boolean;
  loaded: boolean;
  failed: boolean;
  pending: boolean;
  markPending: () => void;
  setFailed: (failed: boolean) => void;
  markLoaded: () => void;
}

export const useSessionListLoadState = create<SessionListLoadState>((set) => ({
  limit: 100,
  more: false,
  loaded: false,
  failed: false,
  pending: false,
  markPending: () => set((s) => (s.pending ? s : { pending: true })),
  setFailed: (failed) => set((s) => (s.failed === failed && !s.pending ? s : { failed, pending: false })),
  markLoaded: () => set((s) => (s.loaded ? s : { loaded: true })),
}));

let epoch = 0;
export const sessionListEpoch = (): number => epoch;

export function resetSessionListLoadState(): void {
  epoch += 1;
  sessionRows.clear();
  useSessionListLoadState.setState({ limit: 100, more: false, loaded: false, failed: false, pending: false });
}

export type ListOutcome = 'refreshed' | 'failed' | 'stale';

/** How the latest list request of connection `since` went, once none is out; `stale` once the connection changed. */
export function latestListOutcome(since: number): Promise<ListOutcome> {
  const outcome = ({ pending, failed }: SessionListLoadState): ListOutcome | null => {
    if (epoch !== since) return 'stale';
    if (pending) return null;
    return failed ? 'failed' : 'refreshed';
  };
  return new Promise((resolve) => {
    const now = outcome(useSessionListLoadState.getState());
    if (now != null) return resolve(now);
    const stop = useSessionListLoadState.subscribe((state) => {
      const settled = outcome(state);
      if (settled == null) return;
      stop();
      resolve(settled);
    });
  });
}
