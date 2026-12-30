// @vitest-environment jsdom
/** The sidebar's order: only the person's own writing moves a session. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { useOutbox } from '@/features/chat/outbox/outbox';
import type { OutboxRecord } from '@/features/chat/outbox/record';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { placeIn, useSessionPlaces } from '@/store/session-places';
import { rowItem } from '../../__tests__/session-rows-fixture';
import type { SessionItem } from '../../view-model/chat-to-thread-custom';
import { arrangeSessions } from '../../view-model/group-sessions';
import { useKeepPlaces } from '../use-keep-places';

const worker = getActiveDaemon().id;
const projects = [{ id: 'proj-a', name: 'A' } as Project];
const order = (items: SessionItem[]) => {
  const { places } = useSessionPlaces.getState();
  const placeOf = (item: SessionItem) => placeIn(places, worker, item);
  return arrangeSessions(items, 'recent', 100, projects, placeOf).flatMap((g) => g.items.map(({ id }) => id));
};
const sending = (chat: string) =>
  act(() => useOutbox.setState({ records: [{ id: `m-${chat}`, worker, chat, state: 'sending' } as OutboxRecord] }));

beforeEach(() => {
  useSessionPlaces.setState({ places: {} });
  useOutbox.setState({ records: [] });
});

it('leaves a session in place when its agent works, and lifts the one the person writes in', () => {
  const at = (id: string, updatedAt: number) => rowItem(id, { updatedAt });
  const before = [at('a', 30), at('b', 20), at('c', 10)];
  const { rerender } = renderHook(({ items }) => useKeepPlaces(items), { initialProps: { items: before } });
  const after = [at('a', 30), at('b', 20), at('c', 90)];
  rerender({ items: after });
  expect(order(after)).toEqual(['a', 'b', 'c']);

  sending('b');
  expect(order(after)).toEqual(['b', 'a', 'c']);

  const fromPhone = [at('a', 30), at('b', 20), rowItem('c', { updatedAt: 90, lastWrittenAt: Date.now() + 1000 })];
  rerender({ items: fromPhone });
  expect(order(fromPhone)).toEqual(['c', 'b', 'a']);
  sending('a');
  expect(order(fromPhone)).toEqual(['a', 'c', 'b']);
});

it('puts a session an agent started beside the one it came from, and lifts a session for its side chat', () => {
  const items = [
    rowItem('a', { updatedAt: 30 }),
    rowItem('b', { updatedAt: 20, sideChatId: 'side' }),
    rowItem('c', { updatedAt: 10 }),
  ];
  const { rerender } = renderHook(({ all }) => useKeepPlaces(all), { initialProps: { all: items } });
  const all = [...items, rowItem('started', { updatedAt: 90, createdByChatId: 'c' })];
  rerender({ all });
  expect(order(all).slice(0, 2)).toEqual(['a', 'b']);

  sending('side');
  expect(order(all).slice(0, 2)).toEqual(['b', 'a']);
});
