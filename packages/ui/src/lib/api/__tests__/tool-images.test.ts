import { afterEach, expect, it, vi } from 'vitest';
import { getToolImage } from '../tool-images';
import { setActiveDaemon } from '../../daemon/active-daemon';
import { LOCAL_DAEMON } from './route-harness';

const IMAGE = { mediaType: 'image/png', data: 'AAAA' };
const ref = (index = 0, query = '') => `/api/chats/chat/tool-result/tool/images/${index}?v=0123456789abcdef${query}`;
const served = (image = IMAGE) =>
  vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: image }) });

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveDaemon(LOCAL_DAEMON);
});

it("fetches from the active daemon with its bearer, including a sub-agent's transcript", async () => {
  setActiveDaemon({ id: 'remote', kind: 'remote', label: 'R', baseUrl: 'https://daemon.example', token: 'tok' });
  const fetcher = served();
  vi.stubGlobal('fetch', fetcher);
  expect(await getToolImage(ref())).toEqual(IMAGE);
  expect(fetcher).toHaveBeenCalledWith(`https://daemon.example${ref()}`, {
    method: 'GET',
    headers: { Authorization: 'Bearer tok' },
  });
  expect(await getToolImage(ref(0, '&agent=worker-1'))).toEqual(IMAGE);
  expect(fetcher).toHaveBeenLastCalledWith(`https://daemon.example${ref(0, '&agent=worker-1')}`, expect.anything());
});

it.each([
  'https://other.example/image',
  '//other.example/image',
  '/api/chats/../settings',
  '/api/other',
  ref(0, '&agent=../x'),
])('rejects untrusted image reference %s before making a request', async (uri) => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await expect(getToolImage(uri)).rejects.toThrow('Invalid tool image reference');
  expect(fetcher).not.toHaveBeenCalled();
});

it('shares pending requests and reuses fetched pixels after a row remounts', async () => {
  const fetcher = served();
  vi.stubGlobal('fetch', fetcher);
  await Promise.all([getToolImage(ref(9)), getToolImage(ref(9))]);
  expect(await getToolImage(ref(9))).toEqual(IMAGE);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('retries a failed request and clears cached images when the daemon changes', async () => {
  const fetcher = served().mockRejectedValueOnce(new Error('Disconnected'));
  vi.stubGlobal('fetch', fetcher);
  await expect(getToolImage(ref(8))).rejects.toThrow('Disconnected');
  await getToolImage(ref(8));
  setActiveDaemon({ ...LOCAL_DAEMON, id: 'other', baseUrl: 'http://127.0.0.1:32114' });
  await getToolImage(ref(8));
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[2]?.[0]).toBe(`http://127.0.0.1:32114${ref(8)}`);
});

it('evicts old image data when the cache reaches its memory budget', async () => {
  const fetcher = served({ mediaType: 'image/png', data: 'A'.repeat(6_000_000) });
  vi.stubGlobal('fetch', fetcher);
  for (let index = 0; index < 4; index++) await getToolImage(ref(index));
  await getToolImage(ref(3));
  expect(fetcher).toHaveBeenCalledTimes(4);
  await getToolImage(ref(0));
  expect(fetcher).toHaveBeenCalledTimes(5);
});
