import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../auth', () => ({
  getActiveToken: vi.fn().mockResolvedValue('tok'),
  getActiveBaseUrl: vi.fn().mockResolvedValue('https://s.example.com'),
}));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

import {
  cancelQueuedMessage,
  getProjects,
  getAuthStatus,
  renameChat,
  getChatMessages,
  getToolResultContent,
  getToolImage,
} from '../api';
import { getActiveToken } from '../auth';
import { daemonClient } from '../daemon-client';

const okJson = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) }) as Response;
const unauthorized = () => ({ ok: false, status: 401, json: async () => ({}) }) as Response;

beforeEach(() => {
  vi.mocked(daemonClient.markAuthRejected).mockClear();
  vi.mocked(getActiveToken).mockResolvedValue('tok');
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

  it('does not mark needs-repair on a 401 from an auth endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));

    await expect(getAuthStatus()).rejects.toThrow('HTTP 401');
    expect(daemonClient.markAuthRejected).not.toHaveBeenCalled();
  });

  it('does not mark needs-repair on a 401 when there was no bearer token', async () => {
    vi.mocked(getActiveToken).mockResolvedValue(null);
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

describe('getChatMessages', () => {
  it('unwraps the ChatHistoryPayload envelope from the daemon', async () => {
    const messages = [{ id: 'm1', chatId: 'c1', type: 'user' }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson({ messages, transcriptMissing: false })));

    await expect(getChatMessages('c1')).resolves.toEqual(messages);
  });
});

describe('getToolResultContent', () => {
  it('fetches the untruncated output for one tool call', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ content: 'the whole output' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getToolResultContent('chat 1', 'toolu_01')).resolves.toBe('the whole output');
    expect(fetchMock.mock.calls[0]![0]).toBe('https://s.example.com/api/chats/chat%201/tool-result/toolu_01');
  });

  it('rejects when the daemon no longer has the result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) } as Response));

    await expect(getToolResultContent('chat_1', 'toolu_01')).rejects.toThrow('HTTP 404');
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

describe('cancelQueuedMessage', () => {
  it('is cancelled when the daemon took the message back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ cancelled: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(cancelQueuedMessage('c1', 'm1')).resolves.toBe('cancelled');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://s.example.com/api/chats/c1/queue/m1');
    expect(init.method).toBe('DELETE');
  });

  it.each(['sent', 'unknown', 'not_found'] as const)('passes on the daemon\u2019s reason %s', async (reason) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson({ cancelled: false, reason })));
    await expect(cancelQueuedMessage('c1', 'm1')).resolves.toBe(reason);
  });

  it('reads a refusal without a reason as unknown, never as sent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okJson({ cancelled: false })));
    await expect(cancelQueuedMessage('c1', 'm1')).resolves.toBe('unknown');
  });
});
