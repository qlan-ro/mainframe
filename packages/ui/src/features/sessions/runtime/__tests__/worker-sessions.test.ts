// @vitest-environment jsdom
/** The sidebar projects every session again whenever an entry or its filter changes identity. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { Project } from '@qlan-ro/mainframe-types';
import { useConsultChats, useWithoutConsults } from '../../../projects/consults/consult-chats';
import type { SessionItem } from '../../view-model/chat-to-thread-custom';
import { markOffline, recordWorker, useWorkerSessions, type WorkerList } from '../worker-sessions';

const item = (id: string, title = id) => ({ id, title, custom: { projectId: 'p' } }) as unknown as SessionItem;
const list = (...items: SessionItem[]): WorkerList => ({
  items,
  projects: [{ id: 'p', name: 'P' } as Project],
  bots: { b: { id: 'b', name: 'Bot', coordinator: false, face: 'pip', chatId: null, projectId: 'p' } },
});
const entry = (id: string) => useWorkerSessions.getState().workers[id];

beforeEach(() => {
  useWorkerSessions.setState({ workers: {} });
  useConsultChats.setState({ asking: {} });
});

it('remembers the title on this device without request or answer text', () => {
  vi.useFakeTimers();
  try {
    const row = item('a', 'Check the build');
    row.custom.waitingText = 'pending request';
    row.custom.lastAnswer = 'previous answer';
    row.custom.outcome = 'written outcome';
    row.custom.failureReason = 'earlier failure';
    recordWorker('w', list(row));
    vi.runOnlyPendingTimers();
    const saved = localStorage.getItem('mf:worker-sessions');
    expect(saved).toContain(row.title);
    expect(saved).not.toContain('pending request');
    expect(saved).not.toContain('previous answer');
    expect(saved).not.toContain('written outcome');
    expect(saved).not.toContain('earlier failure');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the entry of a worker that reports the same again', () => {
  recordWorker('w', list(item('a'), item('b')));
  const first = entry('w');
  recordWorker('w', list(item('a'), item('b')));
  expect(entry('w')).toBe(first);
});

it('takes a changed, moved or removed session and leaves the others alone', () => {
  recordWorker('w', list(item('a'), item('b')));
  const [a] = entry('w')!.items;
  recordWorker('w', list(item('a'), item('b', 'Renamed')));
  expect(entry('w')!.items.map(({ title }) => title)).toEqual(['a', 'Renamed']);
  expect(entry('w')!.items[0]).toBe(a);
  recordWorker('w', list(item('b', 'Renamed'), item('a')));
  expect(entry('w')!.items.map(({ id }) => id)).toEqual(['b', 'a']);
  recordWorker('w', list(item('b', 'Renamed')));
  expect(entry('w')!.items).toHaveLength(1);
});

it('marks a worker that answers the same after an outage as online', () => {
  recordWorker('w', list(item('a')));
  markOffline('w');
  recordWorker('w', list(item('a')));
  expect(entry('w')!.online).toBe(true);
});

it('hands back the sessions themselves while no session has asked a bot', () => {
  const items = [item('a')];
  const { result } = renderHook(() => useWithoutConsults('w'));
  expect(result.current(items)).toBe(items);
});

it('filters again only when a worker whose session asked changes', () => {
  const asking = { [JSON.stringify(['w', 'answer'])]: { workerId: 'asker', chatId: 'question', projectId: 'p' } };
  useConsultChats.setState({ asking });
  recordWorker('asker', list(item('question')));
  const { result } = renderHook(() => useWithoutConsults('w'));
  const first = result.current;
  expect(first([item('answer')])).toEqual([]);
  act(() => recordWorker('w', list(item('a'))));
  act(() => recordWorker('other', list(item('a'))));
  expect(result.current).toBe(first);
  act(() => recordWorker('asker', list()));
  expect(result.current([item('answer')])).toHaveLength(1);
});

it.each([
  ['its project', false, 'p'],
  ['no project, not the hidden one its chat is in', true, NO_PROJECT],
])('puts a bot from a list an older app saved in %s', async (_place, noProject, projectId) => {
  const talk = item('b');
  talk.custom.noProject = noProject;
  const older = { ...list(talk), bots: { b: { name: 'Finch', coordinator: false, face: 'pip' } } };
  localStorage.setItem('mf:worker-sessions', JSON.stringify({ version: 1, workers: { w: older } }));
  vi.resetModules();
  const restarted = await import('../worker-sessions');
  const { w } = restarted.useWorkerSessions.getState().workers;
  expect(restarted.botOfChat(w, 'b')).toMatchObject({ name: 'Finch', projectId });
});
