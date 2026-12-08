import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../lib/auth', () => ({
  getActiveDaemonTarget: vi.fn().mockResolvedValue({
    serverId: null,
    baseUrl: 'http://localhost:31415',
    token: 'token-123',
  }),
}));
vi.mock('../../../../lib/daemon-client', () => ({ daemonClient: {} }));
vi.mock('../../../../store/servers', () => ({ useServersStore: { getState: () => ({ activeId: null }) } }));

import { persistDraftConfig } from '../config-api';

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
  vi.stubGlobal('fetch', mockFetch);
});

function calls() {
  return mockFetch.mock.calls.map(([url, init]) => ({
    url,
    body: JSON.parse((init as RequestInit).body as string),
  }));
}

describe('persistDraftConfig', () => {
  it('patches only the config fields present in the draft', async () => {
    await persistDraftConfig('chat-1', { model: 'gpt-5.5', permissionMode: 'yolo', planMode: true });

    expect(calls()).toEqual([
      {
        url: 'http://localhost:31415/api/chats/chat-1/config',
        body: { model: 'gpt-5.5', permissionMode: 'yolo', planMode: true },
      },
    ]);
  });

  it('never sends adapterId to the config endpoint', async () => {
    await persistDraftConfig('chat-1', { adapterId: 'claude', model: 'gpt-5.5' });

    expect(calls()).toEqual([{ url: 'http://localhost:31415/api/chats/chat-1/config', body: { model: 'gpt-5.5' } }]);
  });

  it('skips the config PATCH entirely when no config field is set', async () => {
    await persistDraftConfig('chat-1', { effort: 'high' });

    const configCall = calls().find((c) => c.url.endsWith('/config'));
    expect(configCall).toBeUndefined();
  });

  it('patches effort when set to a concrete level', async () => {
    await persistDraftConfig('chat-1', { effort: 'high' });

    expect(calls()).toEqual([{ url: 'http://localhost:31415/api/chats/chat-1/tuning', body: { effort: 'high' } }]);
  });

  it('patches effort with null when explicitly cleared', async () => {
    await persistDraftConfig('chat-1', { effort: null });

    expect(calls()).toEqual([{ url: 'http://localhost:31415/api/chats/chat-1/tuning', body: { effort: null } }]);
  });

  it('does not patch effort when it was never touched', async () => {
    await persistDraftConfig('chat-1', { model: 'gpt-5.5' });

    const effortCall = calls().find((c) => c.url.endsWith('/tuning'));
    expect(effortCall).toBeUndefined();
  });

  it('patches only the tuning fields that are non-null', async () => {
    await persistDraftConfig('chat-1', { fast: true, ultracode: null, adaptiveThinking: false });

    expect(calls()).toEqual([
      { url: 'http://localhost:31415/api/chats/chat-1/tuning', body: { fast: true, adaptiveThinking: false } },
    ]);
  });

  it('skips the tuning PATCH entirely when every tuning field is null or unset', async () => {
    await persistDraftConfig('chat-1', { model: 'gpt-5.5' });

    const tuningCall = calls().find((c) => c.url.endsWith('/tuning'));
    expect(tuningCall).toBeUndefined();
  });

  it('sends all three PATCH requests when config, effort, and tuning are all touched', async () => {
    await persistDraftConfig('chat-1', {
      model: 'gpt-5.5',
      permissionMode: 'yolo',
      effort: 'high',
      fast: true,
    });

    expect(calls()).toEqual([
      { url: 'http://localhost:31415/api/chats/chat-1/config', body: { model: 'gpt-5.5', permissionMode: 'yolo' } },
      { url: 'http://localhost:31415/api/chats/chat-1/tuning', body: { effort: 'high' } },
      { url: 'http://localhost:31415/api/chats/chat-1/tuning', body: { fast: true } },
    ]);
  });

  it('sends nothing when the draft config is empty', async () => {
    await persistDraftConfig('chat-1', {});

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
