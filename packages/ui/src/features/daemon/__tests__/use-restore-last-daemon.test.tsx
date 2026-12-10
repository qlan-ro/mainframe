import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { setLastDaemonId } from '@/lib/daemon/last-daemon';
import type { UseDaemonRegistryResult } from '../use-daemon-registry';
import { __resetRestoreGuardForTests, useRestoreLastDaemon } from '../use-restore-last-daemon';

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
    expect(switchTo.mock.calls).toEqual(switches);
  },
);
