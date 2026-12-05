import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const base = vi.hoisted(() => ({ url: 'https://a.example.com' as string | null }));
vi.mock('../auth', () => ({ getActiveBaseUrl: vi.fn(async () => base.url) }));

import { supportsTranscriptReady, versionAtLeast, resetDaemonSupport } from '../daemon-support';

const health = (version: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 503, json: async () => ({ status: 'ok', version }) }) as Response;

beforeEach(() => {
  base.url = 'https://a.example.com';
  resetDaemonSupport();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('versionAtLeast', () => {
  it.each([
    ['2.12.3', true],
    ['2.12.4', true],
    ['v2.13.0', true],
    ['3.0.0', true],
    ['2.12.4-beta.1', true],
    ['2.12.2', false],
    ['2.9.9', false],
    ['1.99.99', false],
    ['0.0.0', false],
    ['unknown', false],
    [undefined, false],
    [12, false],
  ])('%s -> %s', (version, expected) => {
    expect(versionAtLeast(version, '2.12.3')).toBe(expected);
  });
});

describe('supportsTranscriptReady', () => {
  it('reads the public /health of the active server', async () => {
    const fetchMock = vi.fn().mockResolvedValue(health('2.12.4'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(supportsTranscriptReady()).resolves.toBe(true);

    expect(fetchMock.mock.calls[0]![0]).toBe('https://a.example.com/health');
    expect((fetchMock.mock.calls[0]![1] as RequestInit | undefined)?.headers).toBeUndefined();
  });

  it('is false for an older daemon', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(health('2.11.1')));

    await expect(supportsTranscriptReady()).resolves.toBe(false);
  });

  it('shares one probe between concurrent opens and remembers the answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(health('2.12.4'));
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([supportsTranscriptReady(), supportsTranscriptReady()]);
    await supportsTranscriptReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps a separate answer per server', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(health('2.12.4')).mockResolvedValueOnce(health('2.10.0'));
    vi.stubGlobal('fetch', fetchMock);

    const first = await supportsTranscriptReady();
    base.url = 'https://b.example.com';
    const second = await supportsTranscriptReady();

    expect([first, second]).toEqual([true, false]);
  });

  it('is false, and probes again next time, when /health cannot be read', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(health(null, false))
      .mockResolvedValueOnce(health('2.12.4'));
    vi.stubGlobal('fetch', fetchMock);

    expect(await supportsTranscriptReady()).toBe(false);
    expect(await supportsTranscriptReady()).toBe(false);
    expect(await supportsTranscriptReady()).toBe(true);
  });

  it('gives up on a probe that never answers instead of delaying the open', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      }),
    );

    const answer = supportsTranscriptReady();
    await vi.advanceTimersByTimeAsync(2000);

    await expect(answer).resolves.toBe(false);
  });

  it('is false with no active server', async () => {
    base.url = null;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(supportsTranscriptReady()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
