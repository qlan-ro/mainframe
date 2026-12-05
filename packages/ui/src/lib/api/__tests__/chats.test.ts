import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as http from '../http';
import {
  cancelQueuedMessage,
  chatExists,
  discardChat,
  getToolResultContent,
  listChats,
  resumeChat,
  trustWorkspace,
} from '../chats';

describe('resumeChat readiness contract', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('keeps the full lifecycle wait as the default for existing callers', async () => {
    const spy = vi.spyOn(http, 'requestEmpty').mockResolvedValue(undefined);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await resumeChat(0, 'chat-1');
    expect(spy).toHaveBeenCalledWith('POST', 'http://d/api/chats/chat-1/resume');
  });
  it('explicitly opts viewing clients into a persisted initial window', async () => {
    const spy = vi.spyOn(http, 'requestEmpty').mockResolvedValue(undefined);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await resumeChat(0, 'chat-1', { waitFor: 'transcript', initialWindow: true });
    expect(spy).toHaveBeenCalledWith('POST', 'http://d/api/chats/chat-1/resume?waitFor=transcript&initialWindow=true');
  });
  it('opts viewing clients into the transcript-ready response', async () => {
    const spy = vi.spyOn(http, 'requestEmpty').mockResolvedValue(undefined);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await resumeChat(0, 'chat-1', { waitFor: 'transcript' });
    expect(spy).toHaveBeenCalledWith('POST', 'http://d/api/chats/chat-1/resume?waitFor=transcript');
  });
});

describe('chatExists', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
  });

  it('is true for a chat the daemon answers with', async () => {
    const spy = vi.spyOn(http, 'request').mockResolvedValue({ id: 'chat-1' });

    expect(await chatExists('chat-1')).toBe(true);
    expect(spy).toHaveBeenCalledExactlyOnceWith('GET', 'http://d/api/chats/chat-1');
  });

  it('is false for the daemon’s own 404', async () => {
    vi.spyOn(http, 'request').mockRejectedValue(new http.ApiRequestError('Chat not found', [], 404));

    expect(await chatExists('chat-1')).toBe(false);
  });

  it.each([
    ['an unreachable daemon', new TypeError('Failed to fetch')],
    ['a failing one', new http.ApiRequestError('boom', [], 500)],
  ])('answers nothing for %s', async (_what, error) => {
    vi.spyOn(http, 'request').mockRejectedValue(error);

    await expect(chatExists('chat-1')).rejects.toBe(error);
  });
});

describe('trustWorkspace', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('POSTs to the trust-workspace endpoint', async () => {
    const spy = vi.spyOn(http, 'requestEmpty').mockResolvedValue(undefined);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await trustWorkspace(0, 'chat-1');
    expect(spy).toHaveBeenCalledWith('POST', 'http://d/api/chats/chat-1/trust-workspace');
  });
});

describe('discardChat (todo #346)', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('POSTs to the discard endpoint', async () => {
    const spy = vi.spyOn(http, 'requestEmpty').mockResolvedValue(undefined);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await discardChat(0, 'chat-1');
    expect(spy).toHaveBeenCalledWith('POST', 'http://d/api/chats/chat-1/discard');
  });
});

describe('listChats — includeTemporary (todo #346)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('omits the param by default', async () => {
    const spy = vi.spyOn(http, 'request').mockResolvedValue([]);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await listChats(0);
    const url = new URL(spy.mock.calls[0]![1] as string);
    expect(url.searchParams.has('includeTemporary')).toBe(false);
  });

  it('preserves canonical URLs and encodes each filter as one parameter', async () => {
    const spy = vi.spyOn(http, 'request').mockResolvedValue([]);
    vi.spyOn(http, 'apiBase').mockReturnValue('https://DAEMON.example:443');
    await listChats(0, { project: '', tags: ['a b', 'c'], synthetic: ['x', 'y'], includeTemporary: true });
    expect(spy).toHaveBeenCalledWith(
      'GET',
      'https://daemon.example/api/chats?project=&tags=a+b%2Cc&synthetic=x%2Cy&includeTemporary=true',
    );
  });

  it('sets includeTemporary=true when requested', async () => {
    const spy = vi.spyOn(http, 'request').mockResolvedValue([]);
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    await listChats(0, { includeTemporary: true });
    const url = new URL(spy.mock.calls[0]![1] as string);
    expect(url.searchParams.get('includeTemporary')).toBe('true');
  });
});

describe('cancelQueuedMessage', () => {
  beforeEach(() => vi.restoreAllMocks());
  const answered = (data: unknown) => {
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
    return vi.spyOn(http, 'request').mockResolvedValue(data);
  };

  it('is cancelled when the daemon took the message back', async () => {
    const spy = answered({ cancelled: true });
    expect(await cancelQueuedMessage(0, 'chat-1', 'm1')).toBe('cancelled');
    expect(spy).toHaveBeenCalledWith('DELETE', 'http://d/api/chats/chat-1/queue/m1');
  });

  it.each(['sent', 'unknown', 'not_found'] as const)('passes on the daemon’s reason %s', async (reason) => {
    answered({ cancelled: false, reason });
    expect(await cancelQueuedMessage(0, 'chat-1', 'm1')).toBe(reason);
  });

  it('reads a refusal without a reason as unknown, never as sent', async () => {
    answered({ cancelled: false });
    expect(await cancelQueuedMessage(0, 'chat-1', 'm1')).toBe('unknown');
  });

  it.each([undefined, {}])('reads an older daemon’s answer (%o) as taken back', async (data) => {
    answered(data);
    expect(await cancelQueuedMessage(0, 'chat-1', 'm1')).toBe('cancelled');
  });
});

describe('getToolResultContent', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(http, 'apiBase').mockReturnValue('http://d');
  });
  it("reads the chat's own transcript by default and a sub-agent's when named", async () => {
    const spy = vi.spyOn(http, 'request').mockResolvedValue({ content: 'full' });
    expect(await getToolResultContent(0, 'chat-1', 'tool_1')).toBe('full');
    expect(spy).toHaveBeenLastCalledWith('GET', 'http://d/api/chats/chat-1/tool-result/tool_1');
    await getToolResultContent(0, 'chat-1', 'tool_1', 'worker');
    expect(spy).toHaveBeenLastCalledWith('GET', 'http://d/api/chats/chat-1/tool-result/tool_1?agent=worker');
  });
});
