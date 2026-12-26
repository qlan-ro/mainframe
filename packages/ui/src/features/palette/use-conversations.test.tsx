import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { workerApi } from '../projects/placement/worker-client';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { useConversations } from './use-conversations';
import { rowItem } from '../sessions/__tests__/session-rows-fixture';

vi.mock('../projects/placement/worker-client', () => ({ workerLabel: (id: string) => id, workerApi: vi.fn() }));

it('keeps scanning through list updates, labels the speaker and aborts a remote scan on close', async () => {
  const workers = useWorkerSessions.getState().workers;
  const remote = { items: [], online: true, bots: {}, unread: [], projects: [] };
  useWorkerSessions.setState({ workers: { remote } });
  const searchText = vi
    .fn()
    .mockResolvedValueOnce({ hits: [{ id: 'one', snippet: 'Open this', role: 'user' }], skipped: 0 })
    .mockReturnValue(new Promise(() => {}));
  vi.mocked(workerApi).mockResolvedValue({
    sessions: {
      history: async () => Array.from({ length: 25 }, (_, n) => ({ id: n ? String(n) : 'one', status: 'active' })),
      searchText,
    },
  } as unknown as Awaited<ReturnType<typeof workerApi>>);
  const items: ReturnType<typeof rowItem>[] = [];
  const view = renderHook(() => useConversations('open', items, 0));
  try {
    await waitFor(() => expect(view.result.current.matches[0]?.snippet).toContain('Open this'));
    const signal = searchText.mock.calls[1]![2] as AbortSignal;
    act(() => useWorkerSessions.setState({ workers: { remote: { ...remote, items: [rowItem('new')] } } }));
    expect(signal.aborted).toBe(false);
    expect(view.result.current.matches[0]).toMatchObject({ role: 'user' });
    view.unmount();
    expect(signal.aborted).toBe(true);
  } finally {
    view.unmount();
    useWorkerSessions.setState({ workers });
  }
});
