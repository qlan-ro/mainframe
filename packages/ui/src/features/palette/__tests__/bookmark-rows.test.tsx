import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { rowItem } from '@/features/sessions/__tests__/session-rows-fixture';
import { useAllBookmarks } from '@/features/turn-bookmarks/use-all-bookmarks';
import { bookmarkRows } from '../bookmark-rows';

const { request, openSessionPlace } = vi.hoisted(() => ({ request: vi.fn(), openSessionPlace: vi.fn() }));
const daemon = vi.hoisted(() => ({ emit: (_event: object) => {} }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { onEvent: (listener: typeof daemon.emit) => (daemon.emit = listener) },
}));
vi.mock('@/lib/api/http', async (original) => ({ ...(await original<object>()), request }));
vi.mock('@/features/sessions/open-session-place', () => ({ openSessionPlace }));

const at = (month: number, day: number) => new Date(new Date().getFullYear(), month, day).getTime();

it('finds the bookmarks of every session that answers, all of them for "bookmarks", and opens the message', async () => {
  const saved: Record<string, object[]> = {
    b1: [{ messageId: 'm1', excerpt: 'What does CORS cache?', turnTime: at(0, 2) }],
    b2: [{ messageId: 'm2', excerpt: 'Why two retries?', turnTime: at(0, 10) }],
  };
  request.mockImplementation(async (_: string, url: string) => {
    const rows = saved[/chats\/([^/]+)\/bookmarks$/.exec(url)![1]!];
    if (!rows) throw new Error('offline');
    return rows;
  });
  const ids = ['b1', 'b2', 'b3'];
  const { result } = renderHook(() => useAllBookmarks(1, ids, 0));
  await waitFor(() => expect(result.current).toMatchObject({ busy: false, failed: 1 }));

  const sessions = [rowItem('b1'), rowItem('b2')];
  const find = (term: string) => bookmarkRows(result.current.rows, { term, sessions, projects: new Map() });
  expect(find('RETRIES').map(({ title, tag }) => [title, tag])).toEqual([['Why two retries?', 'Jan 10']]);
  expect(find('bookmarks').map(({ title }) => title)).toEqual(['Why two retries?', 'What does CORS cache?']);
  find('cors')[0]!.run();
  expect(openSessionPlace).toHaveBeenCalledExactlyOnceWith({ chatId: 'b1', messageId: 'm1' });
});

it('asks again when a bookmark changed while its session was answering', async () => {
  let answer = (_rows: object[]) => {};
  request.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const ids = ['late'];
  const { result } = renderHook(() => useAllBookmarks(1, ids, 0));
  request.mockClear();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  request.mockResolvedValue([{ messageId: 'new', excerpt: 'Added since', turnTime: 1 }]);
  daemon.emit({ type: 'chat.bookmarks_changed', chatId: 'late' });
  answer([]);
  await waitFor(() => expect(result.current).toMatchObject({ busy: false, rows: [{ excerpt: 'Added since' }] }));
});
