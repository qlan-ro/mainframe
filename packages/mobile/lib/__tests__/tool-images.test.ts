import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => 'uuid') }));
vi.mock('../token-store', () => ({ getToken: vi.fn(), setToken: vi.fn(), clearToken: vi.fn() }));
vi.mock('../auth', () => ({
  getActiveDaemonTarget: async () => ({
    serverId: useServersStore.getState().activeId,
    baseUrl: 'https://s.example.com',
    token: 'tok',
  }),
}));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

import { useServersStore } from '../../store/servers';
import { clearToolImages, loadToolImage, peekToolImage } from '../tool-images';

const uri = (index: number, version = '0123456789abcdef') =>
  `/api/chats/chat_1/tool-result/toolu_01/images/${index}?v=${version}`;
const reply = (data: string) =>
  ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, data: { mediaType: 'image/png', data } }),
  }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  useServersStore.setState({ activeId: null });
  clearToolImages();
  fetchMock = vi.fn().mockResolvedValue(reply('AAAA'));
  vi.stubGlobal('fetch', fetchMock);
});

describe('tool image cache', () => {
  it('shares one request among concurrent callers and reuses the pixels afterwards', async () => {
    const [first, second] = await Promise.all([loadToolImage(uri(0)), loadToolImage(uri(0))]);
    expect(first).toEqual({ mediaType: 'image/png', data: 'AAAA' });
    expect(second).toBe(first);
    expect(await loadToolImage(uri(0))).toBe(first);
    expect(peekToolImage(uri(0))).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keys by the whole reference, so a revised result fetches its new version', async () => {
    fetchMock.mockResolvedValueOnce(reply('OLD')).mockResolvedValueOnce(reply('NEW'));
    expect((await loadToolImage(uri(0, '0000000000000001'))).data).toBe('OLD');
    expect((await loadToolImage(uri(0, '0000000000000002'))).data).toBe('NEW');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('evicts a failed request so it can be retried', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Disconnected'));
    await expect(loadToolImage(uri(0))).rejects.toThrow('Disconnected');
    expect(peekToolImage(uri(0))).toBeUndefined();
    await expect(loadToolImage(uri(0))).resolves.toMatchObject({ data: 'AAAA' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never requests a reference that is not daemon-relative', async () => {
    await expect(loadToolImage('https://other.example/image')).rejects.toThrow('Invalid tool image reference');
    await expect(loadToolImage('//other.example/image')).rejects.toThrow('Invalid tool image reference');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops the oldest pixels once the cache reaches its memory budget', async () => {
    fetchMock.mockResolvedValue(reply('A'.repeat(6_000_000)));
    for (let index = 0; index < 4; index++) await loadToolImage(uri(index));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await loadToolImage(uri(3));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await loadToolImage(uri(0));
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('keeps a recently used image over an older one when trimming', async () => {
    fetchMock.mockResolvedValue(reply('A'.repeat(6_000_000)));
    await loadToolImage(uri(0));
    await loadToolImage(uri(1));
    await loadToolImage(uri(0));
    await loadToolImage(uri(2));
    await loadToolImage(uri(0));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('forgets everything when the active server changes', async () => {
    useServersStore.setState({ activeId: 'one' });
    await loadToolImage(uri(0));
    useServersStore.setState({ activeId: 'two' });
    expect(peekToolImage(uri(0))).toBeUndefined();
    await loadToolImage(uri(0));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache an answer that arrives after the server changed', async () => {
    useServersStore.setState({ activeId: 'one' });
    let answer!: (value: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const pending = loadToolImage(uri(0));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    useServersStore.setState({ activeId: 'two' });
    answer(reply('OLDSERVER'));
    await expect(pending).rejects.toThrow('Active server changed');
    expect(peekToolImage(uri(0))).toBeUndefined();
  });

  it('runs a few requests at a time and starts the rest as they finish', async () => {
    const answers: Array<(value: Response) => void> = [];
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)));
    const loads = [0, 1, 2, 3, 4, 5].map((index) => loadToolImage(uri(index)));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    answers[0]!(reply('A'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    answers.slice(1).forEach((answer) => answer(reply('A')));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6));
    answers.slice(5).forEach((answer) => answer(reply('A')));
    await Promise.all(loads);
  });
});
