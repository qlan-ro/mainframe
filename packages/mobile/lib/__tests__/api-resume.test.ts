import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../auth', () => ({
  getActiveToken: vi.fn().mockResolvedValue('tok'),
  getActiveBaseUrl: vi.fn().mockResolvedValue('https://s.example.com'),
}));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

import { resumeChatRest } from '../api';

const fetchMock = vi.fn();
const requestUrl = () => fetchMock.mock.calls[0]![0] as string;

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', fetchMock);
});

describe('resumeChatRest', () => {
  it('keeps the full lifecycle wait by default', async () => {
    await resumeChatRest('chat 1');

    expect(requestUrl()).toBe('https://s.example.com/api/chats/chat%201/resume');
    expect(fetchMock.mock.calls[0]![1].method).toBe('POST');
  });

  it('opts in to transcript readiness', async () => {
    await resumeChatRest('c1', { waitFor: 'transcript' });

    expect(requestUrl()).toBe('https://s.example.com/api/chats/c1/resume?waitFor=transcript');
  });

  it('opts in to the persisted initial window', async () => {
    await resumeChatRest('c1', { waitFor: 'transcript', initialWindow: true });

    expect(requestUrl()).toBe('https://s.example.com/api/chats/c1/resume?waitFor=transcript&initialWindow=true');
  });
});
