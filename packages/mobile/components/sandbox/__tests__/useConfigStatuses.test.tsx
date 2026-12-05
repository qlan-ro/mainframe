import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import { useSandboxStore } from '../../../store/sandbox';
import { useConfigStatuses } from '../useConfigStatuses';

const NAMES = ['web', 'api'];

describe('useConfigStatuses', () => {
  beforeEach(() => {
    useSandboxStore.setState({ processStatuses: new Map(), tunnelUrls: new Map(), logs: new Map() });
  });

  it('maps each config to its stored status, defaulting to stopped', () => {
    act(() => {
      useSandboxStore.getState().setProcessStatuses('proj', { web: 'running' });
    });
    const { result } = renderHook(() => useConfigStatuses('proj', NAMES));
    expect(result.current).toEqual([
      { name: 'web', status: 'running' },
      { name: 'api', status: 'stopped' },
    ]);
  });

  it('returns a stable reference across re-renders when the store is unchanged', () => {
    const { result, rerender } = renderHook(() => useConfigStatuses('proj', NAMES));
    const first = result.current;
    rerender();
    rerender();
    expect(result.current).toBe(first);
  });

  it('returns an updated array when a config status changes in the store', () => {
    const { result } = renderHook(() => useConfigStatuses('proj', NAMES));
    const before = result.current;
    act(() => {
      useSandboxStore.getState().setProcessStatus('proj', 'api', 'running');
    });
    expect(result.current).not.toBe(before);
    expect(result.current).toEqual([
      { name: 'web', status: 'stopped' },
      { name: 'api', status: 'running' },
    ]);
  });
});
