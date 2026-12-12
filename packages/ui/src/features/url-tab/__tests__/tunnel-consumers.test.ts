/**
 * tunnel-consumers — what leaving a port tells the daemon (#438 criterion 3).
 *
 * The daemon counts consumers across clients, so a tab that leaves releases its own consumer and
 * never stops the tunnel: a second client may still be showing it. Only a daemon that predates
 * consumers (release answers 404) makes the client stop a port that its own departing owner held
 * alone.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { releasePortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import { clearUrlTunnelConsumers, registerUrlTunnelConsumer, releaseUrlTunnelConsumers } from '../tunnel-consumers';
import { tunnelConsumerId } from '../tunnel-consumer-id';
import { addConsumer, emptyConsumerState, releaseConsumers } from '../url-tunnel-ownership';

vi.mock('@/lib/api/tunnel-ports', () => ({ releasePortTunnel: vi.fn(), stopPortTunnel: vi.fn() }));

type Registration = [tabId: string, port: number, started: boolean];
const owner: Registration = ['owner', 5173, true];
const adopter: Registration = ['adopter', 5173, false];

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const register = (...[tabId, port, started]: Registration) =>
  registerUrlTunnelConsumer(tabId, { port, started, daemonHttpPort: 31415 });
const released = () => vi.mocked(releasePortTunnel).mock.calls;

beforeEach(() => {
  vi.clearAllMocks();
  clearUrlTunnelConsumers();
  vi.mocked(stopPortTunnel).mockResolvedValue(undefined);
  vi.mocked(releasePortTunnel).mockResolvedValue({ released: true, stopped: false });
});

it('releases each tab’s own consumer when it closes or retargets, and stops nothing', async () => {
  const [ownerId, adopterId] = [tunnelConsumerId('owner'), tunnelConsumerId('adopter')];
  expect(ownerId).toMatch(/^.+:owner$/);
  expect(adopterId).toMatch(/^.+:adopter$/);
  register(...owner);
  register(...adopter);

  releaseUrlTunnelConsumers(['owner']);
  expect(released()).toEqual([[31415, 5173, ownerId]]);
  register('adopter', 4000, false);
  expect(released().slice(1)).toEqual([[31415, 5173, adopterId]]);
  releaseUrlTunnelConsumers(['adopter']);
  expect(released().slice(2)).toEqual([[31415, 4000, adopterId]]);

  await flush();
  expect(stopPortTunnel).not.toHaveBeenCalled();
});

it.each<[rule: string, tabs: Registration[], closing: string[], stops: number[]]>([
  ['stops a port its owner held alone', [owner], ['owner'], [5173]],
  ['leaves a port another local tab still shows', [owner, adopter], ['owner'], []],
  ['forgets an ownership the tab has since lost', [owner, ['owner', 5173, false]], ['owner'], []],
  ['leaves a shared port its owner retargets from', [owner, adopter, ['owner', 8080, true]], [], []],
  ['leaves an adopted port the tab retargets from', [adopter, ['adopter', 8080, false]], [], []],
])('on a daemon that predates consumers, %s', async (_rule, tabs, closing, stops) => {
  vi.mocked(releasePortTunnel).mockRejectedValue(new ApiRequestError('Not found', [], 404));
  for (const tab of tabs) register(...tab);
  releaseUrlTunnelConsumers(closing);
  await flush();

  expect(releasePortTunnel).toHaveBeenCalled();
  expect(vi.mocked(stopPortTunnel).mock.calls).toEqual(stops.map((port) => [31415, port]));
});

// Asserted on the reducer: the client repeats this stop for every tab whose release answers 404.
it('names a port to stop once when its tabs close together', () => {
  const state = [owner, adopter].reduce(
    (held, [tabId, port, started]) => addConsumer(held, tabId, { port, started, daemonHttpPort: 31415 }).next,
    emptyConsumerState,
  );
  const { next, stop } = releaseConsumers(state, ['owner', 'adopter']);
  expect(stop).toEqual([{ port: 5173, daemonHttpPort: 31415 }]);
  expect(next.byTab).toEqual({});
});

it('reports any other release failure and stops nothing', async () => {
  vi.mocked(releasePortTunnel).mockRejectedValue(new ApiRequestError('Server error', [], 500));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  register(...owner);
  releaseUrlTunnelConsumers(['owner']);
  await flush();

  expect(stopPortTunnel).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('port 5173'), 'Server error');
  warn.mockRestore();
});
