import { act, fireEvent, render } from '@testing-library/react';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Composer } from '../Composer';
import { useChatsStore } from '../../../store/chats';
import { AgentOutboxChip } from '../AgentOutboxChip';
import { useComposerDrafts } from '../../../store/composer-drafts';
import { useOpenEdit } from '../../../store/open-edits';
import { EmbeddedComposer } from './EmbeddedComposer';
import { HeldBatchChanged } from '../../../lib/transcript-bridge';

const { request, adapter, run, voice } = vi.hoisted(() => ({
  voice: { send: vi.fn((_text: string) => false), expect: vi.fn() },
  request: vi.fn(),
  adapter: { id: 'codex', capabilities: { steer: true } },
  run: {
    pause: {} as object,
    gatePending: false,
    running: true,
    hasMessages: true,
    stopping: false,
    heldRows: [] as Array<{ messageId: string; content: string; unconfirmed?: boolean }>,
  },
}));

vi.mock('../AllTasks', () => ({ AllTasks: () => null }));
vi.mock('../../../lib/shared-bots/directory', () => ({ useSharedDirectory: () => undefined }));
vi.mock('../../voice/useChatVoice', () => ({ useChatVoice: () => voice }));
vi.mock('../../../store/adapters', () => ({
  useAdaptersStore: (select: (state: { adapters: (typeof adapter)[] }) => unknown) => select({ adapters: [adapter] }),
}));

vi.mock('../../../store/projects', () => ({
  useProjectsStore: (select: (state: { projects: [] }) => unknown) => select({ projects: [] }),
}));

vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    failure: null,
    state: {
      chatId: 'chat-1',
      gatePending: run.gatePending,
      canSend: true,
      queueRows: [
        { messageId: 'message-1', content: 'First draft', ...run.pause },
        { messageId: 'message-2', content: 'Second draft' },
      ],
      heldRows: run.heldRows,
      queuedCount: 2,
      running: run.running,
      hasMessages: run.hasMessages,
      stopping: run.stopping,
    },
  }),
}));

vi.mock('../../../lib/api', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

vi.mock('../Composer', () => ({
  Composer: ({ draftKey, onSend, canSteer }: ComponentProps<typeof Composer>) => (
    <div>
      {useOpenEdit(draftKey) && <span>Editing</span>}
      <input aria-label="Draft" value={useOpenEdit(draftKey)?.draft.text ?? ''} readOnly />
      {canSteer && <button onClick={() => void onSend('Check the rain plan', [], true)}>Steer</button>}
      <button onClick={() => void onSend('Revised draft', [])}>Submit draft</button>
      <button onClick={() => void onSend('Look', [{ uri: '', base64: '', mediaType: 'image/png', name: 'a.png' }])}>
        Submit photo
      </button>
    </div>
  ),
}));

beforeEach(() => {
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  request.mockReset().mockResolvedValue(true);
  voice.send.mockReset().mockReturnValue(false);
  voice.expect.mockReset();
  run.pause = {};
  useChatsStore.setState({ chats: [] });
  run.gatePending = false;
  Object.assign(run, { stopping: false, running: true, hasMessages: true });
  run.heldRows = [];
});

it('keeps the draft mounted while a request waits and brings it back on demand', () => {
  run.gatePending = true;
  const { getByText, getByLabelText } = render(<EmbeddedComposer chatId="chat-1" />);
  const draft = getByLabelText('Draft');
  expect(draft).not.toBeVisible();
  fireEvent.click(getByText('Write a message'));
  expect(draft).toBeVisible();
});

it('prefills the selected queued message and submits its edit', () => {
  const wrote = vi.fn();
  const { getByRole, getByText } = render(<EmbeddedComposer chatId="chat-1" onWrote={wrote} />);
  fireEvent.click(getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(getByRole('button', { name: 'Edit queued message 2' }));

  expect(getByText('Editing')).toBeTruthy();
  expect(getByRole('textbox', { name: 'Draft' })).toHaveProperty('value', 'Second draft');
  expect(request).not.toHaveBeenCalled();

  fireEvent.click(getByRole('button', { name: 'Submit draft' }));

  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'edit-queued',
    chatId: 'chat-1',
    messageId: 'message-2',
    text: 'Revised draft',
  });
  expect(wrote).not.toHaveBeenCalled();
});

it('removes the selected queued message', () => {
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" />);

  fireEvent.click(getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(getByRole('button', { name: 'Remove queued message 1' }));

  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'remove-queued',
    chatId: 'chat-1',
    messageId: 'message-1',
  });
});

it('lists what a Stop or a lost reply gave back before the queue, and sends it again or removes it', () => {
  run.heldRows = [
    { messageId: 'q-1', content: 'Withdrawn draft' },
    { messageId: 'q-2', content: 'Withdrawn too' },
    { messageId: 'q-3', content: 'Its reply was lost', unconfirmed: true },
  ];
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const { getAllByRole, getAllByText, getByRole } = render(<EmbeddedComposer chatId="chat-1" />);
  fireEvent.click(getByRole('button', { name: 'Show queued messages' }));

  expect(getAllByText('Not sent')).toHaveLength(2);
  expect(getAllByText('May have been sent')).toHaveLength(1);
  expect(getAllByRole('button', { name: /^Queued message / })).toHaveLength(5);
  expect(getAllByRole('button', { name: /Remove queued message/ })).toHaveLength(5);
  fireEvent.click(getByRole('button', { name: 'Send all 3 held messages, 1 may have been sent' }));
  const buttons = alert.mock.calls[0]?.[2] ?? [];
  act(() => buttons.find((button) => button.text === 'Send all 3')?.onPress?.());
  fireEvent.click(getByRole('button', { name: 'Remove queued message 2' }));

  expect(request.mock.calls).toEqual([
    ['chat-1', { type: 'send-held', chatId: 'chat-1', rows: run.heldRows }],
    ['chat-1', { type: 'remove-queued', chatId: 'chat-1', messageId: 'q-2' }],
  ]);
  alert.mockRestore();
});

it.each([true, false])('sends an explicit steer, with a turn known to run: %s', (running) => {
  run.running = running;
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId: 'codex' } as Chat} />);
  fireEvent.click(getByRole('button', { name: 'Steer' }));
  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'send',
    key: expect.any(String),
    text: 'Check the rain plan',
    steer: true,
    images: [],
  });
});

it.each([
  { adapterId: 'other', stopping: false },
  { adapterId: 'codex', stopping: true },
  { adapterId: 'codex', stopping: false, running: false, hasMessages: false },
])('hides Steer for %j', ({ adapterId, ...state }) => {
  Object.assign(run, state);
  const { queryByRole } = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId } as Chat} />);
  expect(queryByRole('button', { name: 'Steer' })).toBeNull();
});

it.each([
  ['the held rows changed before the page could claim them', new HeldBatchChanged(), 'Held messages changed'],
  ['the page could not confirm the send', new Error('unconfirmed'), 'Could not confirm delivery'],
])('tells the user when %s', async (_what, error, title) => {
  run.heldRows = [{ messageId: 'q-1', content: 'Withdrawn draft' }];
  request.mockRejectedValueOnce(error);
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" />);

  await act(async () => fireEvent.click(getByRole('button', { name: 'Send the message that was not sent' })));

  expect(alert.mock.calls.map(([said]) => said)).toEqual([title]);
  if (title === 'Could not confirm delivery') expect(alert.mock.lastCall?.[1]).toContain('before sending it again');
  alert.mockRestore();
});

it('sends typed text through voice while voice takes it, so that its answer is read', () => {
  voice.send.mockReturnValue(true);
  const wrote = vi.fn();
  const chat = { adapterId: 'codex' } as Chat;
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" chat={chat} onWrote={wrote} />);
  fireEvent.click(getByRole('button', { name: 'Submit draft' }));
  expect(voice.send.mock.calls).toEqual([['Revised draft']]);
  expect(wrote).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});

it('tells voice of a photo and a steer before they go out the ordinary way', () => {
  voice.send.mockReturnValue(true);
  request.mockImplementation(async (_chatId, { text }) => {
    expect(voice.expect).toHaveBeenLastCalledWith(text);
    return true;
  });
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId: 'codex' } as Chat} />);
  fireEvent.click(getByRole('button', { name: 'Submit photo' }));
  fireEvent.click(getByRole('button', { name: 'Steer' }));
  expect(request.mock.calls.map(([, { text }]) => text)).toEqual(['Look', 'Check the rain plan']);
});

it('sends typed text the ordinary way when voice cannot take it', () => {
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" />);
  fireEvent.click(getByRole('button', { name: 'Submit draft' }));
  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'send',
    key: expect.any(String),
    text: 'Revised draft',
    steer: undefined,
    images: [],
  });
});

it.each([
  { action: 'Resume', heldByWork: false },
  { action: 'Send now', heldByWork: true },
])('keeps $action on the closed queue line, and opens the queue and results apart', ({ action, heldByWork }) => {
  run.pause = { pauseReason: 'Paused', heldByWork };
  const agentOutbox = [{ entryId: 'e1', fromChatId: 'task', preview: 'Build report' }];
  useChatsStore.setState({ chats: [{ id: 'chat-1', agentOutbox } as unknown as Chat] });
  const view = render(<EmbeddedComposer chatId="chat-1" activity={<AgentOutboxChip chatId="chat-1" />} />);
  expect(view.getByRole('button', { name: action })).toBeVisible();
  expect(view.queryByText('Build report')).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  expect(view.getByText('First draft')).toBeVisible();
  expect(view.queryByText('Build report')).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Show held messages' }));
  expect(view.getByText('Build report')).toBeVisible();
  expect(view.getByRole('button', { name: action })).toBeVisible();
});
