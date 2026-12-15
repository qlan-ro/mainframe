import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import { resetQuota, useQuotaStore } from '../quota';
import { QUOTA_SEED_TIMEOUT_MS, seedQuota } from '../quota-seed';

const getQuota = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/quota', () => ({ getQuota }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const quota = { observedAt: 1 } as unknown as ProviderQuota;

beforeEach(() => {
  getQuota.mockReset();
  resetQuota();
});

describe('seedQuota — seeded flag', () => {
  it.each(['claude', 'agy'])('waits for %s and stores its quota before marking the seed complete', async (provider) => {
    let answer: (q: ProviderQuota | null) => void = () => undefined;
    getQuota.mockImplementation((id: string) =>
      id === provider ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(null),
    );
    seedQuota(1);
    await flush();
    expect(useQuotaStore.getState().seeded).toBe(false);
    answer(quota);
    await flush();
    expect(useQuotaStore.getState().byId[provider]).toEqual(quota);
    expect(useQuotaStore.getState().seeded).toBe(true);
  });

  it.each([
    ['every provider answers with nothing known', () => getQuota.mockResolvedValue(null)],
    ['the requests fail, so unknown is the fact', () => getQuota.mockRejectedValue(new Error('down'))],
  ])('is seeded with nothing when %s', async (_name, answer) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    answer();
    seedQuota(1);
    await flush();
    expect(useQuotaStore.getState()).toMatchObject({ seeded: true, byId: {} });
  });

  it('a superseded seed neither applies its quota nor marks the new one seeded', async () => {
    getQuota.mockImplementation(async (id: string) => (id === 'claude' ? quota : null));
    seedQuota(1);
    getQuota.mockImplementation(() => new Promise(() => undefined));
    seedQuota(2);
    await flush();
    expect(useQuotaStore.getState()).toMatchObject({ seeded: false, byId: {} });
  });

  it('is seeded after a timeout when a request hangs, so the capsule never stays empty', async () => {
    vi.useFakeTimers();
    try {
      getQuota.mockImplementation(() => new Promise(() => undefined));
      seedQuota(1);
      await vi.advanceTimersByTimeAsync(QUOTA_SEED_TIMEOUT_MS - 1);
      expect(useQuotaStore.getState().seeded).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(useQuotaStore.getState().seeded).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
