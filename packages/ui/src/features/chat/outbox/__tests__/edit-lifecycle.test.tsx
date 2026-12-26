import {
  flush,
  LOCAL,
  mount,
  openDraft,
  press,
  reconnect,
  send,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chosenFileFor, useFileReferences } from '../../file-reference/file-reference-store';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { queuedMessageStatus } from '@/lib/api/chats';
import { useCloudAccount } from '@/features/cloud/account';
import { readAll } from '../disk';
import { useOutbox } from '../outbox';
import { accept, acp, loseReply, openChat, refuse, startDaemon, stopDaemon, WAYS, WORDS } from './every-send-kit';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  useCloudAccount.setState({ account: null });
  vi.restoreAllMocks();
});

it('restores a file reference even when creating the first session failed', async () => {
  mount();
  const thread = await openDraft();
  const reference = { name: 'notes.md', text: 'private words' };
  act(() => useFileReferences.getState().choose(thread, { reference, workerId: LOCAL.id }));
  vi.mocked(createAcpSession).mockRejectedValueOnce(new Error('offline'));
  await type(WORDS);
  await send();
  await press('restore');
  expect(chosenFileFor(thread)?.reference).toEqual(reference);
});

async function uncertainEdit() {
  await openChat();
  await type(WORDS);
  await send();
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'not_found' });
  await loseReply();
  await press('restore');
  expect(text()).toBe(WORDS);
}

it.each([true, false])('reuses the key only if the edited message is unchanged (%s)', async (unchanged) => {
  await uncertainEdit();
  if (!unchanged) await type('different');
  await send();
  const keys = acp.promptCalls.slice(1).map((call) => call.request.idempotencyKey);
  expect(keys).toHaveLength(2);
  expect(keys[0] === keys[1]).toBe(unchanged);
});
it.each([true, false])('a late delivery clears only the unchanged box (%s)', async (unchanged) => {
  await uncertainEdit();
  if (!unchanged) await type('keep this edit');
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'delivered' });
  await reconnect();
  expect(text()).toBe(unchanged ? '' : 'keep this edit');
  expect(useOutbox.getState().records.some((r) => r.maybe)).toBe(false);
});
it('flushes the latest text after Edit on pagehide', async () => {
  await openChat();
  await type(WORDS);
  await send();
  await refuse();
  await press('restore');
  await type('new words');
  window.dispatchEvent(new Event('pagehide'));
  expect(readAll()).toMatchObject([{ draft: { text: 'new words' } }]);
});
it('never updates an accepted local message’s issue as a different account', async () => {
  const issue = vi.fn().mockRejectedValue(new Error('offline'));
  useCloudAccount.setState({ account: { profile: { id: 'a' }, api: { issue } } as never });
  await WAYS['a task']!();
  await accept();
  await flush();
  expect(useOutbox.getState().records[0]?.state).toBe('accepted');
  const other = vi.fn().mockResolvedValue({ status: 'done' });
  useCloudAccount.setState({ account: { profile: { id: 'b' }, api: { issue: other } } as never });
  await reconnect();
  expect(other).not.toHaveBeenCalled();
});

it('blocks sending after Edit until the missing file is replaced or explicitly removed', async () => {
  const chat = await openChat();
  const { add } = await import('./outbox-kit');
  act(() => void add({ chat, state: 'failed', message: { text: WORDS }, lost: ['notes.md'], temporary: false }));
  await press('restore');
  await send();
  expect(text()).toBe(WORDS);
  expect(acp.promptCalls).toHaveLength(1);
  await press('discard');
  await send();
  expect(acp.promptCalls).toHaveLength(2);
});

it('keeps the previous saved box while storage refuses a replacement', async () => {
  await uncertainEdit();
  const fail = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  await type('replacement');
  window.dispatchEvent(new Event('pagehide'));
  expect(readAll()[0]?.draft?.text).toBe(WORDS);
  expect(text()).toBe('replacement');
  fail.mockRestore();
  await vi.waitFor(() => expect(readAll()[0]?.draft?.text).toBe('replacement'));
});

it('updates the stored box when a code comment is added after Edit', async () => {
  await uncertainEdit();
  const { comment, COMMENT } = await import('./every-send-kit');
  await comment();
  await vi.waitFor(() => expect(readAll()[0]?.draft?.items).toMatchObject([COMMENT]));
});

it('purges a pending local task update when its sender signs out', async () => {
  const { signOutOfCloud } = await import('@/features/cloud/account');
  const issue = vi.fn().mockRejectedValue(new Error('offline'));
  const transport = async () => ({ status: 200, body: null });
  useCloudAccount.setState({ account: { profile: { id: 'a' }, api: { issue }, transport } as never });
  await WAYS['a task']!();
  await accept();
  await flush();
  expect(readAll()).toMatchObject([{ state: 'accepted', cloud: 'a' }]);
  await act(signOutOfCloud);
  expect(readAll()).toEqual([]);
  expect(useOutbox.getState().records).toEqual([]);
});

it('leaves a closed issue alone when a linked message is accepted', async () => {
  const issue = vi.fn().mockResolvedValue({ status: 'done', revision: 7 });
  const updateIssue = vi.fn();
  useCloudAccount.setState({ account: { profile: { id: 'a' }, api: { issue, updateIssue } } as never });
  await WAYS['a task']!();
  await accept();
  await flush();
  expect(issue).toHaveBeenCalledWith('p1', 'i1');
  expect(updateIssue).not.toHaveBeenCalled();
  expect(readAll()).toEqual([]);
});
