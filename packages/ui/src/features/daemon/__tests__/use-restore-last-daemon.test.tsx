import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { setLastDaemonId } from '@/lib/daemon/last-daemon';
import { useOpenComposer } from '@/features/chat/composer/unsent/open-composers';
import { takeTurn } from '@/features/sessions/navigation-turn';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SwitchOptions } from '../switch-options';
import type { UseDaemonRegistryResult } from '../use-daemon-registry';
import { __resetRestoreGuardForTests, useRestoreLastDaemon } from '../use-restore-last-daemon';

const LOCAL = getActiveDaemon();
afterEach(() => {
  cleanup();
  setActiveDaemon(LOCAL);
});
beforeEach(() => {
  __resetRestoreGuardForTests();
  localStorage.clear();
});

it.each([
  { saved: ['studio'], activeId: 'local', switches: [['studio']] },
  { saved: ['studio'], activeId: 'studio', switches: [] },
  { saved: ['local'], activeId: 'local', switches: [] },
  { saved: [], activeId: 'local', switches: [] },
])(
  'with $saved saved and $activeId active, the loaded registry switches to $switches',
  ({ saved, activeId, switches }) => {
    saved.forEach(setLastDaemonId);
    const switchTo = vi.fn();
    const registryOf = (...ids: string[]) =>
      ({ daemons: ids.map((id) => ({ id })), activeId, switchTo }) as unknown as UseDaemonRegistryResult;
    const { rerender } = renderHook(useRestoreLastDaemon, { initialProps: registryOf('local') });
    expect(switchTo).not.toHaveBeenCalled();

    rerender(registryOf('local', 'studio'));
    rerender(registryOf('local', 'studio'));
    expect(switchTo.mock.calls.map(([id]) => [id])).toEqual(switches);
  },
);

const written = { text: 'typed while it loaded', attachments: [] };
it.each<[what: string, expected: boolean, act: () => void]>([
  ['nothing', true, () => {}],
  ['a session was opened', false, () => void takeTurn()],
  ['another worker was chosen', false, () => setActiveDaemon({ ...getActiveDaemon(), id: 'den' })],
  ['a message was started', false, () => void renderHook(() => useOpenComposer('chat-1', () => written, vi.fn()))],
])('goes to the last worker once it is reachable, unless something happened first: %s', (_what, expected, happen) => {
  setLastDaemonId('studio');
  const switchTo = vi.fn();
  const registry = { daemons: [{ id: 'studio' }], activeId: 'local', switchTo };
  renderHook(useRestoreLastDaemon, { initialProps: registry as unknown as UseDaemonRegistryResult });
  happen();
  // The registry asks right before the switch, once it has the worker's address.
  expect((switchTo.mock.lastCall![1] as SwitchOptions).isCurrent!()).toBe(expected);
});
