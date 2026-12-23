// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const handlers = new Set<(e: any) => void>();
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (h: any) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
  },
}));

import {
  useAdaptersStore,
  useAdapters,
  seedAdapters,
  resetAdapters,
  resetRevisionBaseline,
  applyAdapterModels,
  installAdapterModelsSubscriber,
} from '../adapters.js';

const info = (id: string, rev: number, models: any[], installed = true) => ({
  id,
  name: id,
  description: '',
  installed,
  models,
  modelsRevision: rev,
  catalogSource: 'fallback' as const,
  capabilities: { planMode: true },
});

describe('ui adapters store', () => {
  beforeEach(() => {
    resetAdapters();
    handlers.clear();
  });

  it('resetRevisionBaseline keeps models visible but accepts a tied-revision seed', () => {
    seedAdapters([info('claude', 2, [{ id: 'a', label: 'A' }])]);
    resetRevisionBaseline();
    expect(useAdaptersStore.getState().byId.claude!.models[0]!.id).toBe('a'); // visible
    seedAdapters([info('claude', 2, [{ id: 'b', label: 'B' }])]); // tied rev 2
    expect(useAdaptersStore.getState().byId.claude!.models[0]!.id).toBe('b');
  });

  it('applies a WS update only when strictly newer', () => {
    seedAdapters([info('claude', 2, [{ id: 'a', label: 'A' }])]);
    const unsub = installAdapterModelsSubscriber();
    handlers.forEach((h) =>
      h({ type: 'adapter.models.updated', adapterId: 'claude', models: [{ id: 'x', label: 'X' }], modelsRevision: 1 }),
    );
    expect(useAdaptersStore.getState().byId.claude!.models[0]!.id).toBe('a'); // stale ignored
    const before = useAdaptersStore.getState().byId;
    handlers.forEach((h) =>
      h({ type: 'adapter.models.updated', adapterId: 'claude', models: [{ id: 'y', label: 'Y' }], modelsRevision: 3 }),
    );
    expect(useAdaptersStore.getState().byId.claude!.models[0]!.id).toBe('y');
    expect(useAdaptersStore.getState().byId.claude!.catalogSource).toBe('probed');
    expect(useAdaptersStore.getState().byId).not.toBe(before);
    unsub();
  });

  it('upserts a partial entry when the adapter is unknown (event before seed)', () => {
    applyAdapterModels('codex', [{ id: 'm', label: 'M' }], 4);
    expect(useAdaptersStore.getState().byId.codex!.models[0]!.id).toBe('m');
    seedAdapters([info('codex', 1, [{ id: 'old', label: 'O' }])]); // identity fills, newer models kept
    expect(useAdaptersStore.getState().byId.codex!.name).toBe('codex');
    expect(useAdaptersStore.getState().byId.codex!.models[0]!.id).toBe('m');
  });

  // The seed can miss the probe's 2s cap, so the WS event is the only correction for these fields.
  it('applies installed, its source, capabilities and forkUnavailableReason even when the revision guard rejects the models', () => {
    seedAdapters([info('codex', 5, [{ id: 'a', label: 'A' }], false)]);
    const unsub = installAdapterModelsSubscriber();
    const reason = 'Forking Codex chats needs Codex CLI 0.143.0 or newer (installed: 0.140.0)';
    handlers.forEach((h) =>
      h({
        type: 'adapter.models.updated',
        adapterId: 'codex',
        models: [{ id: 'x', label: 'X' }],
        modelsRevision: 3,
        installed: true,
        capabilities: { planMode: true, autoMode: false, fork: false },
        forkUnavailableReason: reason,
        executableSource: 'config',
      }),
    );
    const codex = useAdaptersStore.getState().byId.codex!;
    expect(codex.models[0]!.id).toBe('a');
    expect(codex.installed).toBe(true);
    expect(codex.capabilities).toEqual({ planMode: true, autoMode: false, fork: false });
    expect(codex.forkUnavailableReason).toBe(reason);
    expect(codex.executableSource).toBe('config');
    unsub();
  });

  it('leaves installed, capabilities and forkUnavailableReason alone when an older daemon omits them', () => {
    seedAdapters([{ ...info('codex', 1, [{ id: 'a', label: 'A' }]), forkUnavailableReason: 'kept' }]);
    applyAdapterModels('codex', [{ id: 'b', label: 'B' }], 2);
    expect(useAdaptersStore.getState().byId.codex).toMatchObject({
      models: [{ id: 'b' }],
      installed: true,
      capabilities: { planMode: true },
      forkUnavailableReason: 'kept',
    });
  });

  it('reset clears the store', () => {
    seedAdapters([info('claude', 1, [])]);
    resetAdapters();
    expect(Object.keys(useAdaptersStore.getState().byId)).toHaveLength(0);
  });
});

describe('useAdapters', () => {
  beforeEach(() => resetAdapters());

  // A new array per render made every effect depending on it rerun (React error #185).
  it('keeps the same array across re-renders until the catalog changes', () => {
    const { result, rerender } = renderHook(() => useAdapters());
    const empty = result.current;
    rerender();
    expect(result.current).toBe(empty);
    expect(empty).toEqual([]);

    seedAdapters([info('claude', 1, [])]);
    rerender();
    const seeded = result.current;
    expect(seeded).not.toBe(empty);
    rerender();
    expect(result.current).toBe(seeded);

    seedAdapters([info('codex', 1, [])]);
    rerender();
    expect(result.current).not.toBe(seeded);
    expect(result.current.map((a) => a.id).sort()).toEqual(['claude', 'codex']);
  });
});
