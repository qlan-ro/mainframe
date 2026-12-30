/** What a message that is not in yet is promised: its own session, its privacy, everything it was written with. */
import {
  aui,
  fill,
  flush,
  LOCAL,
  mount,
  notices,
  openDraft,
  press,
  reconnect,
  region,
  send,
  SETUP,
  switchTo,
  text,
  toast,
  type,
  unsent,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { chosenFileFor, useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import { useCloudAccount } from '@/features/cloud/account';
import * as workspace from '@/features/cloud/workspace';
import { setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { leftBehind } from '@/features/sessions/new-thread/unsent-in-chat';
import { getAttachment, uploadAttachments } from '@/lib/api/attachments';
import { getChat, listChats } from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { restartOutbox as openOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { useOutbox } from '../outbox';
import {
  accept,
  acp,
  comment,
  places,
  refuse,
  openChat,
  startDaemon,
  stopDaemon,
  unanswered,
  WAYS,
  WORDS,
} from './every-send-kit';
import { onDisk } from './outbox-kit';

const updateIssue = vi.fn();
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const issue = vi.fn(async () => ({ status: 'open', revision: 4 }));
  updateIssue.mockReset().mockResolvedValue({});
  useCloudAccount.setState({ account: { profile: { id: 'me' }, api: { issue, updateIssue } } as never });
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  useCloudAccount.setState({ account: null });
  setActiveDaemon(LOCAL);
  vi.restoreAllMocks();
});

const shownThread = () => aui().threads.getState().mainThreadId;
/** The app knows only what it wrote to disk, as after a restart. */
const forgetMemory = () => act(async () => void (await openOutbox()));
/** Edit, and the next session opens before the message box has everything. */
const editAndLeave = async () => {
  const button = within(notices()[0]!).getByTestId('composer-unsent-restore');
  await act(async () => {
    fireEvent.click(button);
    await aui().threads.switchToNewThread();
  });
};

it('puts nothing of an edited message in the session opened while its file is loading', async () => {
  await WAYS['the first message']!();
  const thread = shownThread();
  await refuse();
  await forgetMemory();
  let loaded = (_file: never) => {};
  vi.mocked(getAttachment).mockReturnValue(new Promise((resolve) => (loaded = resolve)));
  await editAndLeave();
  await type('only B');
  await act(async () => loaded({ name: 'plan.txt', data: 'YQ==', mediaType: 'text/plain' } as never));
  await flush();
  expect(text()).toBe('only B');
  expect(aui().composer.getState().attachments).toEqual([]);

  await switchTo(thread);
  expect(places()).toEqual([{ where: 'failed', files: 1 }]);
});

it('keeps the files of an edited message together when another session opens while they are added', async () => {
  mount();
  const thread = await openDraft();
  await type(WORDS);
  for (const name of ['one.txt', 'two.txt', 'three.txt']) {
    await act(() => aui().composer.addAttachment(new File([name], name, { type: 'text/plain' })));
  }
  await send();
  await refuse();
  await editAndLeave();
  await flush();
  expect(aui().composer.getState().attachments).toEqual([]);

  await switchTo(thread);
  // Either all in the box by then, or all in the row still.
  const inRow = unsent().flatMap(({ draft }) => draft?.attachments ?? []);
  expect([...aui().composer.getState().attachments, ...inRow]).toHaveLength(3);
  expect(places()).toEqual([{ where: expect.any(String), files: 3 }]);
});

it('never writes the refused first message of a temporary session to disk', async () => {
  mount();
  const thread = await openDraft();
  act(() => setDraftConfig(thread, { ...SETUP, temporary: true }));
  vi.mocked(createAcpSession).mockResolvedValueOnce({ id: 'tmp', temporary: true } as Chat);
  vi.mocked(getChat).mockImplementation(async (_port, id) => ({ id, projectId: 'p1', temporary: true }) as Chat);
  await type(WORDS);
  await send();
  expect(onDisk()).not.toContain(WORDS);
  await refuse();
  expect(notices()).toHaveLength(1);
  expect(onDisk()).not.toContain(WORDS);
});

it('keeps the text of a referenced file off the disk, and Edit chooses the file again', async () => {
  await openChat();
  const thread = shownThread();
  const reference = { name: 'notes.md', text: 'private words' };
  act(() => useFileReferences.getState().choose(thread, { reference, workerId: LOCAL.id }));
  await type(WORDS);
  await send();
  await refuse();
  expect(onDisk()).toContain(WORDS);
  expect(onDisk()).not.toContain('private words');
  await press('restore');
  expect(chosenFileFor(thread)?.reference).toEqual(reference);
});

it('keeps the row of a message whose session could not be created when the next one creates it', async () => {
  mount();
  const thread = await openDraft();
  const task = { title: 'Ferns', prompt: 'Work on the ferns' };
  act(() => setDraftConfig(thread, { ...SETUP, taskKey: 'issue:p1:i1', task }));
  vi.mocked(createAcpSession).mockRejectedValueOnce(new Error('offline'));
  await type(WORDS);
  await send();
  expect(notices()).toHaveLength(1);

  await type('something else');
  await send();
  await act(async () => acp.promptCalls[0]!.insert('message:0:top:other'));
  await flush();
  expect(notices()).toHaveLength(1);
  expect(notices()[0]).toHaveTextContent(WORDS);
  expect(places()).toEqual([{ where: 'failed', files: 0 }]);
  // The task went with the message that was about it.
  await reconnect();
  expect(updateIssue).not.toHaveBeenCalled();
});

it('knows that the worker has the file of an edited message after a restart, and not one added since', async () => {
  const { chat } = await WAYS['the first message']!();
  await refuse();
  await forgetMemory();
  const plan = { name: 'plan.txt', data: 'YQ==', mediaType: 'text/plain' };
  vi.mocked(getAttachment).mockResolvedValue(plan as never);
  await press('restore');
  await flush();
  expect(aui().composer.getState().attachments).toHaveLength(1);
  expect(leftBehind(chat).filesAtRisk).toBeUndefined();
  await act(() => aui().composer.addAttachment(new File(['b'], 'new.txt', { type: 'text/plain' })));
  expect(leftBehind(chat).filesAtRisk).toBe('some');
});

it.each(['Edit', 'a restart and Edit'])('keeps each note on its own file through a failed send and %s', async (way) => {
  await openChat();
  const thread = shownThread();
  for (const words of ['first', 'second'])
    await act(() => aui().composer.addAttachment(new File([words], 'image.png', { type: 'image/png' })));
  const notesOnFiles = () =>
    aui()
      .composer.getState()
      .attachments.map(({ id }) => draftItemsOf(thread).find((item) => item.id === id)?.note);
  const { attachments } = aui().composer.getState();
  act(() => {
    for (const [i, { id, name }] of attachments.entries())
      useDraftContent.getState().noteOn(thread, { on: 'file', id, name }, `note ${i + 1}`);
  });
  await type(WORDS);
  vi.mocked(uploadAttachments).mockResolvedValueOnce(['up-1', 'up-2'] as never);
  await send();
  expect(notesOnFiles()).toEqual([]);
  expect(unanswered()[0]!.text).toContain('`image.png` (picture 2 of 2): note 2');
  await refuse();
  if (way !== 'Edit') await forgetMemory();
  vi.mocked(getAttachment).mockImplementation(
    async (_port, _chat, id) => ({ name: 'image.png', data: btoa(id), mediaType: 'image/png' }) as never,
  );
  await press('restore');
  await flush();
  expect(notesOnFiles()).toEqual(['note 1', 'note 2']);
  expect(draftItemsOf(thread)).toHaveLength(2);
});

it('keeps what was written about a picture that a restart lost', async () => {
  mount();
  const thread = await openDraft();
  await fill(thread);
  vi.mocked(uploadAttachments).mockRejectedValueOnce(new Error('offline'));
  await send();
  await forgetMemory();
  await press('restore');
  expect([text(), ...draftItemsOf(thread).map(({ note }) => note)].join('\n')).toContain('sketch');
});

it('shows and sends a held message only while its own computer is open', async () => {
  await WAYS['a held row']!();
  await refuse();
  expect(region('main').getByTestId('chat-queued-send-now')).toBeVisible();
  act(() => setActiveDaemon({ ...LOCAL, id: 'remote-1', kind: 'remote' }));
  await type('redraw');
  expect(region('main').queryByTestId('chat-queued-message')).toBeNull();
  act(() => setActiveDaemon(LOCAL));
  await type('');
  expect(region('main').getByTestId('chat-queued-message')).toHaveTextContent(WORDS);
});

it('moves the task of a message that was edited before it went in', async () => {
  await WAYS['a task']!();
  await refuse();
  await press('restore');
  expect(text()).toBe(`${WORDS}\n\nWork on the ferns`);
  expect(updateIssue).not.toHaveBeenCalled();
  await send();
  await accept();
  await vi.waitFor(() => expect(updateIssue).toHaveBeenCalledOnce());
});

it.each([
  [null, { assigneeId: 'my-seat' }],
  ['olivia', {}],
])('gives a started task to the person only when nobody has it: %s', async (assigneeId, assigned) => {
  vi.spyOn(workspace, 'seatIn').mockReturnValue('my-seat');
  useCloudAccount.setState({
    account: {
      profile: { id: 'me' },
      api: { issue: async () => ({ status: 'open', revision: 4, assigneeId }), updateIssue },
    } as never,
  });
  await WAYS['a task']!();
  await accept();
  await vi.waitFor(() => expect(updateIssue).toHaveBeenCalledOnce());
  expect(updateIssue.mock.lastCall![2]).toEqual({ revision: 4, status: 'in_progress', ...assigned });
});

it('never says that a message of comments was sent when it was refused', async () => {
  await openChat();
  toast.success.mockClear();
  await comment();
  await send();
  await refuse();
  expect(notices()[0]).toHaveTextContent(WORDS);
  expect(toast.success).not.toHaveBeenCalled();
});

it('puts no comment of project A on a line of project B, and says that it was left out', async () => {
  mount();
  const thread = await openDraft();
  vi.mocked(createAcpSession).mockRejectedValueOnce(new Error('offline'));
  await comment();
  await type('ship it');
  await send();
  act(() => setDraftConfig(thread, { ...SETUP, projectId: 'p2' }));
  await press('restore');
  expect(text()).toBe('ship it');
  expect(draftItemsOf(thread)).toEqual([]);
  expect(toast.info).toHaveBeenCalledWith(
    'Draft changed',
    expect.objectContaining({ description: 'Removed 1 code note' }),
  );
});

it('still knows a returned message as unsent once its text moved to the chat’s own tab', async () => {
  const { showChat } = mount();
  await openDraft();
  await type('hello');
  await send();
  await act(async () => acp.promptCalls[0]!.insert('message:0:top:hello'));
  await type(WORDS);
  await send();
  await refuse();
  await press('restore');
  const chat = acp.promptCalls[0]!.sessionId;
  vi.mocked(listChats).mockResolvedValue([{ id: chat, projectId: 'p1', title: 'Chat' } as Chat]);
  await openDraft();
  await showChat(chat);
  await vi.waitFor(() => expect(places()).toEqual([{ where: 'box:tab', files: 0 }]));
  expect(useOutbox.getState().records).toMatchObject([{ state: 'placed', message: { text: WORDS } }]);

  fireEvent.change(region('tab').getByTestId('chat-composer-input'), { target: { value: '' } });
  await flush();
  expect(useOutbox.getState().records).toEqual([]);
});
