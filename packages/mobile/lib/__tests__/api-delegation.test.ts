import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../auth', () => ({
  getActiveDaemonTarget: vi.fn().mockResolvedValue({ serverId: null, baseUrl: 'https://s.example.com', token: 'tok' }),
}));
vi.mock('../../store/servers', () => ({ useServersStore: { getState: () => ({ activeId: null }) } }));
vi.mock('../daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));

import { cancelAgentOutboxEntry, cancelDelegatedTask, retryAgentOutboxEntry } from '../api';

const okEmpty = () => ({ ok: true, status: 200, json: async () => ({ success: true }) }) as Response;
const notFound = () => ({ ok: false, status: 404, json: async () => ({}) }) as Response;

beforeEach(() => vi.unstubAllGlobals());

describe('cancelDelegatedTask', () => {
  it('POSTs the parent chat delegated-task cancel route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okEmpty());
    vi.stubGlobal('fetch', fetchMock);

    await cancelDelegatedTask('parent1', 'task9');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://s.example.com/api/chats/parent1/delegated-tasks/task9/cancel');
    expect(init.method).toBe('POST');
  });

  it('rejects when the daemon no longer knows the task', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(notFound()));
    await expect(cancelDelegatedTask('parent1', 'gone')).rejects.toThrow('HTTP 404');
  });
});

describe('agent outbox entry actions', () => {
  it.each([
    { name: 'cancel DELETEs the entry', call: cancelAgentOutboxEntry, method: 'DELETE' },
    { name: 'retry POSTs the entry', call: retryAgentOutboxEntry, method: 'POST' },
  ])('$name', async ({ call, method }) => {
    const fetchMock = vi.fn().mockResolvedValue(okEmpty());
    vi.stubGlobal('fetch', fetchMock);

    await call('chat 1', 'ob/7');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://s.example.com/api/chats/chat%201/agent-outbox/ob%2F7');
    expect(init.method).toBe(method);
  });
});
