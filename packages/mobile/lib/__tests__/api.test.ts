import { describe, it, expect, vi, beforeEach } from 'vitest';

let activeId = 'server-a';

vi.mock('../auth', () => ({
  getToken: vi.fn(),
  getActiveDaemonTarget: vi
    .fn()
    .mockResolvedValue({ serverId: 'server-a', baseUrl: 'https://s.example.com', token: 'tok' }),
}));
vi.mock('../../store/servers', () => ({ useServersStore: { getState: () => ({ activeId }) } }));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

import { getProjects, getAuthStatus, registerPushToken, renameChat, getToolImage } from '../api';
import { getActiveDaemonTarget, getToken } from '../auth';
import { daemonClient } from '../daemon-client';

const okJson = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) }) as Response;
const unauthorized = () => ({ ok: false, status: 401, json: async () => ({}) }) as Response;

beforeEach(() => {
  activeId = 'server-a';
  vi.mocked(getToken).mockResolvedValue('tok');
  vi.mocked(daemonClient.markAuthRejected).mockClear();
  vi.mocked(getActiveDaemonTarget).mockResolvedValue({
    serverId: 'server-a',
    baseUrl: 'https://s.example.com',
    token: 'tok',
  });
});

describe('api base + auth resolution', () => {
  it('targets the active server base url with a bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson([{ id: 'p1' }]));
    vi.stubGlobal('fetch', fetchMock);

    const projects = await getProjects();

    expect(projects).toEqual([{ id: 'p1' }]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://s.example.com/api/projects');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('marks the active server needs-repair on a 401 for a bearer request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));

    await expect(getProjects()).rejects.toThrow('HTTP 401');
    expect(daemonClient.markAuthRejected).toHaveBeenCalledTimes(1);
  });

  it('rejects a late 401 after the active server changes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        activeId = 'server-b';
        return unauthorized();
      }),
    );

    await expect(getProjects()).rejects.toThrow('Active server changed');
    expect(daemonClient.markAuthRejected).not.toHaveBeenCalled();
  });

  it('leaves a freshly repaired server connected after a 401 for its previous token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        vi.mocked(getToken).mockResolvedValue('replacement');
        return unauthorized();
      }),
    );

    await expect(getProjects()).rejects.toThrow('HTTP 401');
    expect(daemonClient.markAuthRejected).not.toHaveBeenCalled();
  });

  it('does not mark needs-repair on a 401 from an auth endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));

    await expect(getAuthStatus()).rejects.toThrow('HTTP 401');
    expect(daemonClient.markAuthRejected).not.toHaveBeenCalled();
  });

  it('does not mark needs-repair on a 401 when there was no bearer token', async () => {
    vi.mocked(getActiveDaemonTarget).mockResolvedValue({
      serverId: 'server-a',
      baseUrl: 'https://s.example.com',
      token: null,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));

    await expect(getProjects()).rejects.toThrow('HTTP 401');
    expect(daemonClient.markAuthRejected).not.toHaveBeenCalled();
  });
});

describe('renameChat', () => {
  it('PATCHes the chat title endpoint with the given title', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ id: 'c1', title: 'New title' }));
    vi.stubGlobal('fetch', fetchMock);

    const chat = await renameChat('c1', 'New title');

    expect(chat).toEqual({ id: 'c1', title: 'New title' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://s.example.com/api/chats/c1/title');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ title: 'New title' });
  });
});

describe('getToolImage', () => {
  const uri = '/api/chats/chat_1/tool-result/toolu_01/images/0?v=0123456789abcdef';

  it('fetches the original pixels from the active server with its bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ mediaType: 'image/png', data: 'AAAA' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getToolImage(uri)).resolves.toEqual({ mediaType: 'image/png', data: 'AAAA' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`https://s.example.com${uri}`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it.each([
    'https://other.example/api/chats/chat_1/tool-result/toolu_01/images/0?v=0123456789abcdef',
    '//other.example/api/chats/chat_1/tool-result/toolu_01/images/0?v=0123456789abcdef',
    'http://127.0.0.1/image',
    '/api/chats/../settings',
    '/api/chats/chat_1/tool-result/../../images/0?v=0123456789abcdef',
    '/api/other',
    '/api/chats/chat_1/tool-result/toolu_01/images/0',
    `${uri}&redirect=https://other.example`,
    '',
  ])('rejects the untrusted reference %j without a request or credentials leaving the app', async (bad) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(getToolImage(bad)).rejects.toThrow('Invalid tool image reference');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['no pixels', { mediaType: 'image/png', data: '' }],
    ['a non-image media type', { mediaType: 'text/html', data: 'AAAA' }],
    ['a malformed body', { nope: true }],
  ])('rejects a reply with %s', async (_name, body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson(body)));
    await expect(getToolImage(uri)).rejects.toThrow('Tool image not available');
  });

  it('rejects when the daemon no longer has the image', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) } as Response));
    await expect(getToolImage(uri)).rejects.toThrow('HTTP 404');
  });
});

it('registers the native push token with the paired daemon', async () => {
  const fetchMock = vi.fn().mockResolvedValue(okJson(undefined));
  vi.stubGlobal('fetch', fetchMock);

  await expect(registerPushToken('device-1', 'push-token')).resolves.toBeUndefined();
  expect(fetchMock).toHaveBeenCalledWith(
    'https://s.example.com/api/auth/register-push',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      body: JSON.stringify({ deviceId: 'device-1', pushToken: 'push-token' }),
    }),
  );
});
