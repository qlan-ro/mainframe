/** Which endpoint a typed URL reaches, if any, and the identity this install pairs with. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmPairing, verifyDaemon } from '../pair-daemon';

const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
vi.stubGlobal('fetch', network);

const verifyAndPair = (url: string) =>
  Promise.allSettled([verifyDaemon(url), confirmPairing(url, 'ABC123', 'This Mac')]);

beforeEach(() => {
  localStorage.clear();
  network.mockReset();
});

describe('remote daemon endpoint', () => {
  it.each([
    ['tunnel.example.com', 'https://tunnel.example.com'],
    ['h:8443', 'https://h:8443'],
    ['https://h/', 'https://h'],
    ['https://h/path', 'https://h'],
    ['https://studio.example.com:443', 'https://studio.example.com'],
    ['http://127.0.0.1:31500', 'http://127.0.0.1:31500'],
    ['HTTP://LocalHost:31500', 'http://localhost:31500'],
  ])('%s is verified and paired at %s', async (typed, origin) => {
    network.mockImplementation(async () => Response.json({ success: true, data: { token: 't', deviceId: 'd' } }));
    await verifyAndPair(typed);
    expect(network.mock.calls.map(([url]) => url)).toEqual([`${origin}/health`, `${origin}/api/auth/confirm`]);
  });

  it.each([
    ['http://192.168.1.10:31415', 'refused-insecure', 'insecure', 0],
    ['http://box.example.com', 'refused-insecure', 'insecure', 0],
    // The webview CSP cannot express an IPv6 literal.
    ['http://[::1]:31500', 'refused-insecure', 'insecure', 0],
    ['not a url ##', 'unreachable', 'network', 0],
    ['https://offline.example.com', 'unreachable', 'network', 2],
  ])('%s fails as %s, then %s, after %i requests', async (typed, reason, kind, requests) => {
    network.mockRejectedValue(new TypeError('offline'));
    const [verified, paired] = await verifyAndPair(typed);
    expect(verified).toEqual({ status: 'fulfilled', value: { ok: false, reason } });
    expect(paired).toMatchObject({ status: 'rejected', reason: { name: 'PairingError', kind } });
    expect(network).toHaveBeenCalledTimes(requests);
  });
});

it('pairs with one generated device id for the life of the install', async () => {
  network.mockImplementation(async () => Response.json({ success: true, data: { token: 't', deviceId: 'd' } }));
  await confirmPairing('https://h', 'ABC123', 'This Mac');
  await confirmPairing('https://h', 'DEF456', 'This Mac');
  const ids = network.mock.calls.map(
    ([, init]) => (JSON.parse(init.body as string) as { clientDeviceId: string }).clientDeviceId,
  );
  expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(ids[1]).toBe(ids[0]);
  expect(localStorage.getItem('mf:client-device-id')).toBe(ids[0]);
});
