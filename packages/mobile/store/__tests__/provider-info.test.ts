import { describe, it, expect, beforeEach } from 'vitest';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import { applyProviderQuota, resetQuota, useQuotaStore } from '../quota';
import {
  applyProviderCliStatus,
  applyProviderCliUpdateStarted,
  resetProviderCliStatuses,
  seedProviderCliStatuses,
  useCliUpdateStore,
} from '../cli-update';
import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';

const quota = (observedAt: number, usedPercent = 10): ProviderQuota => ({
  status: 'ok',
  modelWindows: [],
  observedAt,
  weekly: { kind: 'weekly', usedPercent, resetsAt: null },
});

const cli = (overrides: Partial<ProviderCliStatus> = {}): ProviderCliStatus => ({
  adapterId: 'claude',
  installedVersion: '2.1.0',
  latestVersion: '2.2.0',
  updateAvailable: true,
  installMethod: 'npm',
  updateCommand: 'npm i -g x',
  canUpdate: true,
  checkFailed: false,
  ...overrides,
});

beforeEach(() => {
  resetQuota();
  resetProviderCliStatuses();
});

describe('quota store', () => {
  it('keeps the held blob when an older one arrives', () => {
    applyProviderQuota('claude', quota(2000, 50));
    applyProviderQuota('claude', quota(1000, 5));
    expect(useQuotaStore.getState().byId.claude?.weekly?.usedPercent).toBe(50);
  });

  it('applies a newer or equal-timestamp blob wholesale', () => {
    applyProviderQuota('codex', {
      ...quota(1000),
      session: { kind: 'session', usedPercent: 30, resetsAt: null },
    });
    applyProviderQuota('codex', quota(1000, 20));
    expect(useQuotaStore.getState().byId.codex?.session).toBeUndefined();
    expect(useQuotaStore.getState().byId.codex?.weekly?.usedPercent).toBe(20);
  });
});

describe('cli update store', () => {
  it('replaces a provider status wholesale', () => {
    seedProviderCliStatuses([cli(), cli({ adapterId: 'codex' })]);
    applyProviderCliStatus(cli({ updateAvailable: false }));
    expect(useCliUpdateStore.getState().byId.claude?.updateAvailable).toBe(false);
    expect(Object.keys(useCliUpdateStore.getState().byId).sort()).toEqual(['claude', 'codex']);
  });

  it('does not roll a pushed run back when the slower update reply lands', () => {
    const finished = cli({
      update: { state: 'succeeded', output: 'done', startedAt: 100, finishedAt: 200, permissionDenied: false },
    });
    applyProviderCliStatus(finished);
    applyProviderCliUpdateStarted(
      cli({ update: { state: 'running', output: '', startedAt: 100, permissionDenied: false } }),
    );
    expect(useCliUpdateStore.getState().byId.claude?.update?.state).toBe('succeeded');
  });

  it('accepts the reply for a run it has not seen yet', () => {
    applyProviderCliUpdateStarted(
      cli({ update: { state: 'running', output: '', startedAt: 300, permissionDenied: false } }),
    );
    expect(useCliUpdateStore.getState().byId.claude?.update?.state).toBe('running');
  });
});
