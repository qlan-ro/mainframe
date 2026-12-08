import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../auth', () => ({
  getActiveDaemonTarget: async () => ({
    serverId: useServersStore.getState().activeId,
    baseUrl: 'https://s.example.com',
    token: 'tok',
  }),
}));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

vi.mock('../../store/servers', () => ({
  useServersStore: { getState: () => ({ activeId: 'server-1' }) },
}));

import { useServersStore } from '../../store/servers';
import { loadProviderInfo } from '../provider-info';
import { resetQuota, useQuotaStore } from '../../store/quota';
import { resetProviderCliStatuses, useCliUpdateStore } from '../../store/cli-update';

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const notFound = () => ({ ok: false, status: 404, json: async () => ({}) }) as Response;

const claudeStatus = {
  adapterId: 'claude',
  installedVersion: '2.1.0',
  updateAvailable: false,
  installMethod: 'native',
  updateCommand: '',
  canUpdate: true,
  checkFailed: false,
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetQuota();
  resetProviderCliStatuses();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('loadProviderInfo', () => {
  it('seeds CLI statuses and quota from the daemon', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/api/providers/cli-status')) return ok({ success: true, data: [claudeStatus] });
        if (url.endsWith('/api/providers/claude/quota'))
          return ok({ success: true, data: { status: 'ok', modelWindows: [], observedAt: 9 } });
        return ok({ success: true });
      }),
    );
    loadProviderInfo();
    await flush();
    expect(useCliUpdateStore.getState().byId.claude?.installedVersion).toBe('2.1.0');
    expect(useQuotaStore.getState().byId.claude?.observedAt).toBe(9);
    expect(useQuotaStore.getState().byId.codex).toBeUndefined();
  });

  it('leaves both stores empty on a daemon without the routes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => notFound()),
    );
    loadProviderInfo();
    await flush();
    expect(useCliUpdateStore.getState().byId).toEqual({});
    expect(useQuotaStore.getState().byId).toEqual({});
  });
});
