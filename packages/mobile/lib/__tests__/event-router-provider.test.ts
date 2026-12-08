import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { DaemonEvent, ProviderCliStatus } from '@qlan-ro/mainframe-types';

vi.mock('../daemon-client', () => ({ daemonClient: {} }));

import { useAdaptersStore } from '../../store/adapters';

import { routeEvent } from '../event-router';
import { resetQuota, useQuotaStore } from '../../store/quota';
import { resetProviderCliStatuses, useCliUpdateStore } from '../../store/cli-update';

const cliStatus: ProviderCliStatus = {
  adapterId: 'codex',
  installedVersion: '0.9.0',
  latestVersion: '1.0.0',
  updateAvailable: true,
  installMethod: 'homebrew',
  updateCommand: 'brew upgrade codex',
  canUpdate: true,
  checkFailed: false,
};

beforeEach(() => {
  resetQuota();
  resetProviderCliStatuses();
});

describe('routeEvent provider events', () => {
  it('stores a provider.cli.updated status by adapter', () => {
    routeEvent({ type: 'provider.cli.updated', status: cliStatus });
    expect(useCliUpdateStore.getState().byId.codex?.latestVersion).toBe('1.0.0');
  });

  it('ignores a provider.cli.updated payload without a status', () => {
    routeEvent({ type: 'provider.cli.updated' } as unknown as DaemonEvent);
    expect(useCliUpdateStore.getState().byId).toEqual({});
  });

  it('stores a provider.quota.updated blob by adapter', () => {
    routeEvent({
      type: 'provider.quota.updated',
      adapterId: 'claude',
      quota: {
        status: 'ok',
        modelWindows: [],
        observedAt: 5,
        weekly: { kind: 'weekly', usedPercent: 81, resetsAt: null },
      },
    } as DaemonEvent);
    expect(useQuotaStore.getState().byId.claude?.weekly?.usedPercent).toBe(81);
  });
});

it('applies live model catalogs without allowing older revisions to replace newer ones', () => {
  useAdaptersStore.getState().setAdapters([{ id: 'claude', name: 'Claude', models: [], modelsRevision: 1 }]);
  routeEvent({
    type: 'adapter.models.updated',
    adapterId: 'claude',
    models: [{ id: 'new', label: 'New' }],
    modelsRevision: 3,
  });
  routeEvent({ type: 'adapter.models.updated', adapterId: 'claude', models: [], modelsRevision: 2, installed: true });
  const [adapter] = useAdaptersStore.getState().adapters;
  expect(adapter?.models?.map(({ id }) => id)).toEqual(['new']);
  expect(adapter?.installed).toBe(true);
});
