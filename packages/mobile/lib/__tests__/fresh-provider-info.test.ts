import { beforeEach, expect, it, vi } from 'vitest';

const { checkProviderCli, refreshProviderQuota } = vi.hoisted(() => ({
  checkProviderCli: vi.fn(),
  refreshProviderQuota: vi.fn(),
}));
vi.mock('../api', () => ({ checkProviderCli, refreshProviderQuota }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('../token-store', () => ({ clearToken: async () => {} }));

import type { ProviderCliStatus, ProviderQuota } from '@qlan-ro/mainframe-types';
import { applyProviderCliStatus, useCliUpdateStore } from '../../store/cli-update';
import { applyProviderQuota, useQuotaStore } from '../../store/quota';
import { useServersStore } from '../../store/servers';
import { cliKey, freshenProviderInfo, useFreshness } from '../fresh-provider-info';
import { resetProviderInfo } from '../provider-info';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const quota = (observedAt: number, usedPercent = 10): ProviderQuota => ({
  status: 'ok',
  observedAt,
  modelWindows: [],
  weekly: { kind: 'weekly', usedPercent, resetsAt: null },
});
const program = (adapterId: string, checkedAt: number) =>
  ({ adapterId, checkedAt, latestVersion: '1', updateAvailable: false }) as ProviderCliStatus;

beforeEach(() => {
  resetProviderInfo();
  useServersStore.setState({ activeId: 'one' });
  checkProviderCli.mockReset().mockImplementation(async (id: string) => program(id, NOW));
  refreshProviderQuota.mockReset().mockImplementation(async () => quota(NOW, 34));
  for (const id of ['claude', 'agy']) applyProviderQuota(id, quota(NOW - 60_000));
});

it('gets only what is old, and keeps the last numbers until the new ones are there', async () => {
  applyProviderQuota('codex', quota(NOW - HOUR, 27));
  applyProviderCliStatus(program('claude', NOW - 60_000));
  applyProviderCliStatus(program('codex', NOW - 4 * HOUR));
  const done = freshenProviderInfo(NOW);
  expect(useFreshness.getState().busy).toEqual(new Set([cliKey('codex'), 'codex']));
  expect(useQuotaStore.getState().byId.codex?.weekly?.usedPercent).toBe(27);
  await done;
  expect(refreshProviderQuota.mock.calls).toEqual([['codex']]);
  expect(checkProviderCli.mock.calls).toEqual([['codex']]);
  expect(useQuotaStore.getState().byId.codex?.weekly?.usedPercent).toBe(34);
  expect(useCliUpdateStore.getState().byId.codex?.checkedAt).toBe(NOW);
  expect(useFreshness.getState().busy.size).toBe(0);
});

it('says that no numbers came, keeps the old ones and asks again only later', async () => {
  applyProviderQuota('codex', quota(NOW - HOUR, 27));
  refreshProviderQuota.mockRejectedValue(new Error('offline'));
  await freshenProviderInfo(NOW);
  await freshenProviderInfo(NOW + 60_000);
  expect(refreshProviderQuota).toHaveBeenCalledTimes(1);
  expect(useFreshness.getState().failed).toEqual(new Set(['codex']));
  expect(useQuotaStore.getState().byId.codex?.weekly?.usedPercent).toBe(27);
});

it('drops an answer that comes after the phone moved to another worker', async () => {
  applyProviderQuota('codex', quota(NOW - HOUR, 27));
  const done = freshenProviderInfo(NOW);
  useServersStore.setState({ activeId: 'two' });
  resetProviderInfo();
  await done;
  expect(useQuotaStore.getState().byId).toEqual({});
});
