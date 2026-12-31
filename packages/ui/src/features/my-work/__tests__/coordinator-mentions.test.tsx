/** A message from Home that mentions a project's coordinator: it arrives in that coordinator's own chat. */
import { Harness } from '../../chat/composer/__tests__/composer-field-harness';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AssistantRuntime } from '@assistant-ui/react';
import {
  PROMPT_REFUSED,
  type BotDirectory,
  type MainframeCapabilities,
  type QueuedMessageRef,
} from '@qlan-ro/mainframe-types';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import {
  fieldText,
  findField,
  pressKey,
  setFieldMode,
  typeInto,
} from '../../chat/composer/__tests__/composer-field-driver';
import { useDraftContent } from '../../chat/composer/draft-content/draft-content-store';
import { makeController, makeChat, type ControllerRig } from '../../chat/controller/__tests__/acp-test-kit';
import { keyedMessageId } from '../../chat/controller/keyed-message-id';
import { BotExchangeSlots } from '../../chat/messages/BotExchanges';
import { resetOutbox } from '../../chat/outbox/__tests__/outbox-kit';
import { recordsOf } from '../../chat/outbox/outbox';
import { useExchangeAnchors } from '../../projects/consults/exchange-anchors';
import { useDirectory } from '../../projects/bot-listings';
import { usePlacement } from '../../projects/placement/placement-store';
import { chatControllerRegistry } from '../../sessions/runtime/chat-controller-registry';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { getChat } from '@/lib/api/chats';
import { useAdaptersStore } from '@/store/adapters';
import { useUiPrefs } from '@/store/ui-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { CoordinatorMentions } from '../coordinators/CoordinatorMentions';

/** The coordinator's conversation. The composer harness also offers it as a session. */
const CHAT = 'chat-9';
const fake = vi.hoisted(() => ({
  open: vi.fn(),
  opened: vi.fn(),
  upload: vi.fn(),
  bound: vi.fn(),
  access: vi.fn(),
  threads: [] as { remoteId: string; custom: { unreadAt?: string } }[],
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { open: fake.open } }));
vi.mock('@/lib/api/attachments', () => ({ uploadAttachments: fake.upload }));
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: fake.opened, openSessionOn: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), info: vi.fn() } }));
vi.mock('../../cloud/workspace', async (original) => ({
  ...(await original<typeof import('../../cloud/workspace')>()),
  hasLocalBinding: fake.bound,
  projectAccess: fake.access,
}));
vi.mock('../../chat/view-model/message-data', async (original) => ({
  ...(await original<typeof import('../../chat/view-model/message-data')>()),
  useThreadMessages: () => [],
}));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => fake.threads }));
const projects = [
  { id: 'n', name: 'northwind' },
  { id: 'l', name: 'larder-web' },
];
vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects }) }));

const coordinator = (id: string, chatId: string | null) => ({ id, name: 'Coordinator', coordinator: true, chatId });
const listing = (bot: object) => ({ loading: false, data: { bots: [bot] } as unknown as BotDirectory });

let rig: ControllerRig;
let runtime: AssistantRuntime;

function start(options?: Parameters<typeof makeController>[1]) {
  rig = makeController(CHAT, options);
  vi.spyOn(chatControllerRegistry, 'getOrCreate').mockReturnValue(rig.ctrl);
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no picture previews.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo');
  setFieldMode('textarea');
  localStorage.clear();
  resetOutbox();
  fake.threads = [];
  fake.open.mockResolvedValue({ id: CHAT });
  fake.upload.mockResolvedValue(['att-1']);
  vi.mocked(getChat).mockResolvedValue(makeChat({ id: CHAT }));
  useDraftContent.setState({ byThread: {} });
  useExchangeAnchors.setState({ bySession: {} });
  useUnreadStore.setState({ unread: new Set() });
  usePlacement.setState({ pins: {}, opened: {} });
  useDirectory.setState({
    entries: new Map([
      ['n', listing(coordinator('n-lead', CHAT))],
      ['l', listing(coordinator('l-lead', null))],
    ]),
  });
  start();
});

async function openHome() {
  render(
    <DaemonPortProvider port={31415}>
      <CoordinatorMentions conversation="home">
        <BotExchangeSlots>{null}</BotExchangeSlots>
        <Harness onRuntime={(value) => (runtime = value)} />
      </CoordinatorMentions>
    </DaemonPortProvider>,
  );
  const field = await findField();
  act(() => field.focus());
  return field;
}

async function mention(field: HTMLElement, query = '@north') {
  typeInto(field, query);
  await screen.findByTestId('composer-bot-item-n');
  pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-n')).toBeNull());
}

async function write(text = 'Is this the right logo?') {
  const field = await openHome();
  act(() => useDraftContent.getState().add('thread-1', [{ kind: 'quote', quote: 'Use the new logo', note: '' }]));
  const picture = new File(['pixels'], 'logo.png', { type: 'image/png' });
  await act(async () => runtime.thread.composer.addAttachment(picture));
  await mention(field);
  typeInto(field, text);
  return field;
}
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
const sent = async (times = 1) => {
  await waitFor(() => expect(rig.acpClient.promptCalls).toHaveLength(times));
  return rig.acpClient.promptCalls[times - 1]!;
};
const line = () => screen.findByTestId(`home-sent-${CHAT}`);

it('lists each coordinator once, as its project and its name, and finds it by either', async () => {
  const field = await openHome();
  typeInto(field, '@');
  await screen.findByTestId('composer-bot-item-n');
  const names = () => screen.getAllByRole('option').map((option) => option.textContent);
  expect(names()).toEqual(['northwind Coordinator', 'larder-web Coordinator']);
  typeInto(field, 'coord');
  await waitFor(() => expect(names()).toHaveLength(2));
  pressKey(field, 'Escape');
  typeInto(field, ' ');
  await mention(field, '@wind');
  expect(screen.getByTestId('composer-chip-private-bot')).toHaveTextContent('@northwind Coordinator');
});

it('puts the message with its picture and quote in the coordinator’s own chat and says so in Home', async () => {
  const field = await write();
  send();
  const prompt = await sent();
  expect(prompt).toMatchObject({ sessionId: CHAT, text: '> Use the new logo\n\nIs this the right logo?' });
  expect(prompt.extra?._meta).toMatchObject({ '_mainframe.dev': { attachmentIds: ['att-1'] } });
  const picture = { name: 'logo.png', mediaType: 'image/png', data: btoa('pixels') };
  expect(fake.upload).toHaveBeenCalledExactlyOnceWith(9999, CHAT, [picture]);
  expect(fieldText(field)).not.toBe('');

  await act(async () => prompt.insert('m1'));
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(runtime.thread.composer.getState().attachments).toEqual([]);
  expect(await line()).toHaveTextContent('Sent to northwind / Coordinator');
  expect(fake.opened).not.toHaveBeenCalled();

  cleanup();
  await useExchangeAnchors.persist.rehydrate();
  await openHome();
  fireEvent.click(await line());
  expect(fake.opened).toHaveBeenCalledExactlyOnceWith(CHAT);
});

const REFUSED = { code: PROMPT_REFUSED, data: { '_mainframe.dev': { reason: 'Claude is no longer signed in.' } } };
it.each([
  ['refused it', REFUSED, 'no longer signed in'],
  ['lost the connection', new PromptConnectionLost(), 'connection to Mainframe was lost'],
])('keeps everything in Home when the worker %s, and sends the same message again', async (_, error, says) => {
  const field = await write();
  const before = fieldText(field);
  send();
  const first = await sent();
  await act(async () => first.refuse(error));
  expect(await screen.findByRole('alert')).toHaveTextContent(says);
  expect(fieldText(field)).toBe(before);
  expect(runtime.thread.composer.getState().attachments).toHaveLength(1);
  expect(useDraftContent.getState().byThread['thread-1']).toHaveLength(1);
  expect(recordsOf(CHAT)).toEqual([]);
  expect(screen.queryByTestId(`home-sent-${CHAT}`)).toBeNull();

  send();
  const second = await sent(2);
  expect(second.request.idempotencyKey).toBe(first.request.idempotencyKey);
  await act(async () => second.insert('m1'));
  await waitFor(() => expect(fieldText(field)).toBe(''));
});

const STEERS = { id: 'claude', capabilities: { steer: true } };
it.each([
  ['waits behind', 'queue', undefined],
  ['steers', 'steer', 'steer'],
] as const)(
  '%s the running turn of a busy coordinator, as Enter does there',
  async (_, enterWhileRunning, delivery) => {
    start({ capabilities: { queuedPrompts: true } as MainframeCapabilities });
    useAdaptersStore.setState({ byId: { claude: STEERS as never } });
    useUiPrefs.setState({ enterWhileRunning });
    await rig.ctrl.load();
    act(() => rig.acpClient.emitUpdate(CHAT, { sessionUpdate: 'state_update', state: 'running' } as never));
    expect(rig.ctrl.getState().runState.type).toBe('running');
    const field = await write();
    send();
    const prompt = await sent();
    expect((prompt.extra?._meta as Record<string, { delivery?: string }>)['_mainframe.dev']?.delivery).toBe(delivery);

    const messageId = await keyedMessageId(CHAT, prompt.request.idempotencyKey!);
    const row = { messageId, chatId: CHAT, uuid: 'u', content: prompt.text, timestamp: '2026-12-31T10:00:00.000Z' };
    await act(async () => rig.acpClient.emitQueueState(CHAT, [row as QueuedMessageRef]));
    await waitFor(() => expect(fieldText(field)).toBe(''));
    expect(await line()).toBeVisible();
    // A Stop there gives it back there, as any message of that chat.
    await act(async () => prompt.refuse({ code: -32603, message: 'gone' }));
    await waitFor(() => expect(recordsOf(CHAT)).toHaveLength(1));
  },
);

it('marks only the last line to a chat, and only for what came after the message', async () => {
  fake.threads = [{ remoteId: CHAT, custom: { unreadAt: 'before' } }];
  useUnreadStore.setState({ unread: new Set([CHAT]) });
  const field = await write();
  for (const [index, id] of ['m1', 'm2'].entries()) {
    if (index) {
      await mention(field);
      typeInto(field, 'And this?');
    }
    send();
    const prompt = await sent(index + 1);
    await act(async () => prompt.insert(id));
    await waitFor(() => expect(fieldText(field)).toBe(''));
  }
  expect(screen.queryByText('Unread')).toBeNull();
  fake.threads = [{ remoteId: CHAT, custom: { unreadAt: 'after' } }];
  for (const unread of [[], [CHAT]]) act(() => useUnreadStore.setState({ unread: new Set(unread) }));
  const lines = await screen.findAllByTestId(`home-sent-${CHAT}`);
  expect(lines.map((each) => /Unread/.test(each.textContent!))).toEqual([false, true]);
});

it.each([
  ['access was revoked', () => fake.access.mockReturnValue(null), 'no longer have access'],
  ['access is still being checked', () => fake.access.mockReturnValue(undefined), 'Wait for Mainframe Cloud'],
  [
    'it works on another worker',
    () => {
      fake.bound.mockReturnValue(false);
      const pin = { workerId: 'studio', projectId: 'sp', chatId: 'there' };
      usePlacement.setState({ pins: { [`coordinator:${JSON.stringify(['local', 'n'])}`]: pin } });
    },
    'Open its chat there',
  ],
])('sends nothing and keeps the message when %s', async (_, arrange, says) => {
  fake.bound.mockReturnValue(true);
  arrange();
  const field = await write();
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent(says);
  expect(fieldText(field)).toContain('Is this the right logo?');
  expect(rig.acpClient.promptCalls).toEqual([]);
});

it('sends nothing while the project’s folder is gone, and the same message once it is back', async () => {
  await rig.ctrl.load();
  vi.mocked(getChat).mockResolvedValue(makeChat({ id: CHAT, directoryMissing: true }));
  await write();
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent('folder is missing');
  expect(rig.acpClient.promptCalls).toEqual([]);
  // The worker tells every loaded chat.
  await act(() => rig.ctrl.refresh());
  vi.mocked(getChat).mockResolvedValue(makeChat({ id: CHAT }));
  send();
  expect((await sent()).text).toContain('Is this the right logo?');
});
