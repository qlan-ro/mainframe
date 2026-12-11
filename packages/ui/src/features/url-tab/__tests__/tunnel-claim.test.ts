/**
 * tunnel-claim — the transitions of the URL tab's ownership state machine (#281 D10/AC12) that
 * `UrlTabInstance.tunnel-ownership.test.tsx` cannot produce through a mounted tab.
 */
import { expect, it } from 'vitest';
import { claimOwns, claimReducer, entryDaemonState, type ClaimSignal, type TunnelClaim } from '../tunnel-claim';

const here = { httpPort: 31415, port: 5173 };
const otherPort = { httpPort: 31415, port: 4000 };
const otherDaemon = { httpPort: 31500, port: 5173 };

/** A claim on its second attempt that has not seen the daemon hold its tunnel yet. */
const unseen: TunnelClaim = { ...here, attempt: 1, sawEntry: false };
const seen: TunnelClaim = { ...unseen, sawEntry: true };
const chipError = entryDaemonState({ state: 'error', error: 'fetch failed', errorOrigin: 'client' });

it.each<[rule: string, claim: TunnelClaim | null, signal: ClaimSignal, next: TunnelClaim | null]>([
  ['rebinding to no port drops it', seen, { type: 'rebind', ...here, port: null }, null],
  ['rebinding to another daemon drops it', seen, { type: 'rebind', ...otherDaemon }, null],
  [
    'a Retry over a live entry keeps it under the new attempt',
    seen,
    { type: 'start-issued', ...here, attempt: 2, entryExisted: true },
    { ...seen, attempt: 2 },
  ],
  [
    'a Retry over an empty store keeps it but forgets what it saw',
    seen,
    { type: 'start-issued', ...here, attempt: 2, entryExisted: false },
    { ...unseen, attempt: 2 },
  ],
  [
    'a start on another port drops it instead of moving it',
    unseen,
    { type: 'start-issued', ...otherPort, attempt: 1, entryExisted: false },
    null,
  ],
  [
    'a start on another daemon drops it instead of moving it',
    unseen,
    { type: 'start-issued', ...otherDaemon, attempt: 1, entryExisted: false },
    null,
  ],
  ['an older attempt’s rejection is ignored', seen, { type: 'start-rejected', ...here, attempt: 0 }, seen],
  ['a rejection on another port is ignored', seen, { type: 'start-rejected', ...otherPort, attempt: 1 }, seen],
  ['a rejection on another daemon is ignored', seen, { type: 'start-rejected', ...otherDaemon, attempt: 1 }, seen],
  ['no entry yet means the start is in flight', unseen, { type: 'daemon-state', ...here, state: 'absent' }, unseen],
  ['a chip’s rejected start is not daemon truth', seen, { type: 'daemon-state', ...here, state: chipError }, seen],
  ['state on another port is ignored', seen, { type: 'daemon-state', ...otherPort, state: 'error' }, seen],
  ['state on another daemon is ignored', seen, { type: 'daemon-state', ...otherDaemon, state: 'error' }, seen],
  ['state alone claims nothing', null, { type: 'daemon-state', ...here, state: 'ready' }, null],
  ['a local clear forgets what it saw', seen, { type: 'local-clear', ...here }, unseen],
  ['a local clear on another port is ignored', seen, { type: 'local-clear', ...otherPort }, seen],
  ['a local clear on another daemon is ignored', seen, { type: 'local-clear', ...otherDaemon }, seen],
  ['a replacement on another port is ignored', seen, { type: 'replaced', ...otherPort }, seen],
])('%s', (_rule, claim, signal, next) => {
  const result = claimReducer(claim, signal);
  expect(result).toEqual(next);
  // An unchanged claim keeps its reference, so an idempotent signal re-renders nothing.
  if (next === claim) expect(result).toBe(claim);
});

it('a claim owns only the daemon and port it named', () => {
  expect(claimOwns(seen, here.httpPort, here.port)).toBe(true);
  expect(claimOwns(seen, otherPort.httpPort, otherPort.port)).toBe(false);
  expect(claimOwns(seen, otherDaemon.httpPort, otherDaemon.port)).toBe(false);
  expect(claimOwns(seen, here.httpPort, null)).toBe(false);
});
