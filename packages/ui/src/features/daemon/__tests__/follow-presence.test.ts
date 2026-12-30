import { afterEach, expect, it, vi } from 'vitest';
import { setActiveDaemon, updateActiveDaemonToken } from '@/lib/daemon/active-daemon';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { installPresenceFollower } from '../follow-presence';

afterEach(() => {
  setActiveDaemon(buildLocalTarget(0));
  resetHostForTesting();
});

it('names the paired computer in use to the shell, and never this one or a shared project worker', () => {
  const host = new FakeHostBridge();
  const follow = vi.spyOn(host.presence, 'follow');
  setHostForTesting(host);
  setActiveDaemon(buildLocalTarget(31415));
  const stop = installPresenceFollower();

  const studio = { id: 'studio', kind: 'remote' as const, label: 'Studio', baseUrl: 'https://studio.example' };
  setActiveDaemon({ ...studio, token: 'first' });
  updateActiveDaemonToken('studio', 'second');
  setActiveDaemon({ ...studio, id: 'workspace:shared', baseUrl: 'https://shared.example', token: 'ticket' });
  stop();
  setActiveDaemon({ ...studio, token: 'late' });

  expect(follow.mock.calls.map(([daemon]) => daemon)).toEqual([
    null,
    { baseUrl: 'https://studio.example', token: 'first' },
    { baseUrl: 'https://studio.example', token: 'second' },
    null,
  ]);
});
