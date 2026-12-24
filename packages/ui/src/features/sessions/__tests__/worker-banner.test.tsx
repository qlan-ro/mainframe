import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { getHost, resetHostForTesting } from '@/lib/host';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { studio } = workers;

beforeEach(async () => {
  useWorkerSessions.setState({ workers: {} });
  resetWorkerRetries();
  await installWorkers();
  studio.projects = [project('p-studio', 'Northwind')];
  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10)];
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('raises a banner when a session on another worker asks for attention, and for nothing else', async () => {
  const notify = vi.spyOn(getHost(), 'notify').mockResolvedValue();
  show();
  await vi.waitFor(() => expect(studio.sockets.size).toBe(1));
  const send = (kind: string) =>
    studio.send({
      type: 'chat.notification',
      chatId: 'c1',
      level: 'success',
      title: 'Approval needed',
      body: 'Approve it',
      kind,
    } as DaemonEvent);
  send('task_complete');
  expect(notify).not.toHaveBeenCalled();
  send('attention_request');
  expect(notify).toHaveBeenCalledExactlyOnceWith('Approval needed', 'Approve it');
});

it('marks a session whose turn ended while the open event stream said nothing', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show();
  await vi.waitFor(() => expect(studio.sockets.size).toBe(1));
  await act(() => vi.advanceTimersByTimeAsync(5000));
  const unread = () => useWorkerSessions.getState().workers.studio?.unread;
  expect(unread()).toEqual([]);

  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 0)];
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(studio.sockets.size).toBe(1);
  expect(unread()).toEqual(['c1']);
});
