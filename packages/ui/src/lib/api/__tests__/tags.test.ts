import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Tag } from '@qlan-ro/mainframe-types';
import { createTag, getChatTags, setChatTags } from '../tags';
import { setActiveDaemon } from '../../daemon/active-daemon';

const LOCAL_DAEMON = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:31415',
  token: null,
} as const;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const port = 31415;

const tagFixture: Tag = {
  name: 'backend',
  color: 'blue',
  createdAt: '2026-06-01T00:00:00.000Z',
};

const chatId = 'chat-abc123';

// ---------------------------------------------------------------------------
// fetch mock helpers
// ---------------------------------------------------------------------------

function mockFetchOk(data: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true, data }),
    }),
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
  setActiveDaemon({ ...LOCAL_DAEMON });
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveDaemon({ ...LOCAL_DAEMON });
});

describe('createTag', () => {
  it('sends body {"name":"backend","color":"red"} when color is provided', async () => {
    mockFetchOk({ ...tagFixture, color: 'red' });

    await createTag(port, 'backend', 'red');

    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:31415/api/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name":"backend","color":"red"}',
    });
  });
});

describe('getChatTags', () => {
  it('calls GET http://127.0.0.1:31415/api/chats/:id/tags', async () => {
    mockFetchOk(['backend', 'frontend']);

    await getChatTags(port, chatId);

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:31415/api/chats/chat-abc123/tags', { method: 'GET' });
  });
});

describe('setChatTags', () => {
  it('sends body {"tags":[]} when the tag list is empty', async () => {
    mockFetchOk([]);

    await setChatTags(port, chatId, []);

    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:31415/api/chats/chat-abc123/tags', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{"tags":[]}',
    });
  });
});
