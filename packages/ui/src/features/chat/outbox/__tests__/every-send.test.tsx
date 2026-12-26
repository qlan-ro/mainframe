/**
 * Every way to send against everything that can happen to it: the words and the files are in exactly one place, and
 * the daemon gets them once at most.
 */
import { reconnect, region } from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCloudAccount } from '@/features/cloud/account';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useOutbox } from '../outbox';
import {
  accept,
  loseReply,
  places,
  refuse,
  restart,
  startDaemon,
  stopDaemon,
  unanswered,
  WAYS,
  type Sent,
} from './every-send-kit';

const issue = vi.fn();
const updateIssue = vi.fn();
const records = () => useOutbox.getState().records;
const count = ({ files }: Sent) => (files ? 1 : 0);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  issue.mockReset().mockRejectedValue(new Error('Cloud is offline'));
  updateIssue.mockReset().mockResolvedValue({});
  useCloudAccount.setState({ account: { profile: { id: 'me' }, api: { issue, updateIssue } } as never });
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  useCloudAccount.setState({ account: null });
  vi.restoreAllMocks();
});

/** Edit moves it whole into the message box of `surface`. */
async function edit(surface: string, sent: Sent) {
  const row = region(surface);
  const button = row.queryByTestId('composer-unsent-restore') ?? row.getByTestId('chat-queued-edit');
  await act(async () => fireEvent.click(button));
  await waitFor(() => expect(places()).toEqual([{ where: `box:${surface}`, files: count(sent) }]));
  expect(row.queryByTestId('composer-unsent')).toBeNull();
  expect(row.queryByTestId('chat-queued-message')).toBeNull();
}

describe.each(Object.entries(WAYS))('%s', (way, start) => {
  it('is with the daemon once accepted', async () => {
    const sent = await start();
    expect(unanswered()).toHaveLength(1);
    await accept();
    expect(places()).toEqual([{ where: 'daemon', files: count(sent) }]);
    expect(unanswered()).toEqual([]);
    if (way !== 'a task') return expect(records()).toEqual([]);
    // Cloud has not said yet that the task moved.
    expect(records()).toMatchObject([{ state: 'accepted', setup: { taskKey: 'issue:p1:i1' } }]);
    issue.mockResolvedValue({ status: 'open', revision: 4 });
    await reconnect();
    await waitFor(() => expect(records()).toEqual([]));
    expect(updateIssue).toHaveBeenCalledExactlyOnceWith('p1', 'i1', { revision: 4, status: 'in_progress' });
  });

  it('stays in its row when refused, and Edit brings all of it back', async () => {
    const sent = await start();
    await refuse();
    expect(places()).toEqual([{ where: 'failed', files: count(sent) }]);
    await edit(sent.surface, sent);
    expect(unanswered()).toEqual([]);
    expect(updateIssue).not.toHaveBeenCalled();
  });

  it('is offered again after a lost reply only until the daemon says it has it', async () => {
    const sent = await start();
    await loseReply();
    await reconnect();
    await waitFor(() => expect(places()).toEqual([{ where: 'daemon', files: count(sent) }]));
    expect(unanswered()).toEqual([]);
    expect(screen.queryByTestId('composer-unsent')).toBeNull();
  });

  it('survives the offload of its session', async () => {
    const sent = await start();
    act(() => chatControllerRegistry.dispose(sent.chat));
    await refuse();
    expect(places()).toEqual([{ where: expect.stringMatching(/^(failed|uncertain)$/), files: count(sent) }]);
    expect(unanswered()).toEqual([]);
  });

  it('is still there after a restart, and Edit brings all of it back', async () => {
    const sent = await start();
    const asked = unanswered().length;
    await restart(sent);
    expect(places()).toEqual([{ where: 'uncertain', files: count(sent) }]);
    expect(unanswered()).toHaveLength(asked);
    await edit(sent.surface === 'side chat' ? 'side chat' : 'tab', sent);
  });

  it('is kept in memory when the storage is denied, and its row says so', async () => {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(localStorage, 'setItem').mockImplementation(denied);
    vi.spyOn(localStorage, 'getItem').mockImplementation(denied);
    const sent = await start();
    await refuse();
    expect(places()).toEqual([{ where: 'failed', files: count(sent) }]);
    expect(region(sent.surface).getByText(/could not be saved/)).toBeVisible();
    await edit(sent.surface, sent);
  });
});
