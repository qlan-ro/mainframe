/** A message from Home that mentions a project's coordinator: it arrives in that coordinator's own chat. */
// First, so the modules below load with the mocks it sets.
import {
  CHAT,
  coordinator,
  fake,
  line,
  mention,
  openHome,
  rig,
  runtime,
  send,
  sent,
  start,
  write,
} from './coordinator-mentions-harness';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PROMPT_REFUSED, type MainframeCapabilities, type QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { fieldText, pressKey, replaceText, typeInto } from '../../chat/composer/__tests__/composer-field-driver';
import { useDraftContent } from '../../chat/composer/draft-content/draft-content-store';
import { makeChat } from '../../chat/controller/__tests__/acp-test-kit';
import { keyedMessageId } from '../../chat/controller/keyed-message-id';
import { recordsOf } from '../../chat/outbox/outbox';
import { ownerProject } from '../../cloud-team/__tests__/fixtures';
import { useExchangeAnchors } from '../../projects/consults/exchange-anchors';
import { usePlacement } from '../../projects/placement/placement-store';
import { takeTurn } from '../../sessions/navigation-turn';
import { getChat } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { useAdaptersStore } from '@/store/adapters';
import { useUiPrefs } from '@/store/ui-prefs';
import { useUnreadStore } from '@/store/unread-store';

it('lists each coordinator once, as its face, its project and its name, and finds it by either', async () => {
  const field = await openHome();
  typeInto(field, '@');
  await screen.findByTestId('composer-bot-item-n');
  const names = () => screen.getAllByRole('option').map((option) => option.textContent);
  expect(names()).toEqual(['northwind Coordinator', 'larder-web Coordinator']);
  const faces = screen.getAllByRole('option').map((option) => option.querySelector('img')?.dataset.face);
  expect(faces).toEqual(['pip', 'nova']);
  typeInto(field, 'coord');
  await waitFor(() => expect(names()).toHaveLength(2));
  pressKey(field, 'Escape');
  typeInto(field, ' ');
  await mention(field, '@wind');
  const chip = screen.getByTestId('composer-chip-private-bot');
  expect(chip).toHaveTextContent('@northwind Coordinator');
  expect(chip.querySelector('img')).toHaveAttribute('data-face', 'pip');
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
  expect(screen.getByRole('status')).toHaveTextContent(/^Sent to northwind \/ Coordinator$/);
  expect(fake.opened).not.toHaveBeenCalled();

  cleanup();
  await useExchangeAnchors.persist.rehydrate();
  await openHome();
  await line();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  fireEvent.click(await line());
  expect(fake.opened).toHaveBeenCalledExactlyOnceWith(CHAT, expect.any(Function));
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

it.each<[string, (field: HTMLElement) => HTMLElement | Promise<HTMLElement>]>([
  [
    'Home’s box was emptied',
    (field) => {
      replaceText(field, '');
      return field;
    },
  ],
  [
    'the worker was removed',
    () => {
      cleanup();
      forgetWorkers(() => true);
      return openHome();
    },
  ],
])('takes the same words as another message once %s after a failure', async (_, meanwhile) => {
  let field = await openHome();
  const ask = async () => {
    await mention(field);
    typeInto(field, 'Yes');
    send();
  };
  await ask();
  const first = await sent();
  await act(async () => first.refuse(new PromptConnectionLost()));
  await screen.findByRole('alert');
  field = await meanwhile(field);
  await ask();
  const second = await sent(2);
  expect(second.text).toBe(first.text);
  expect(second.request.idempotencyKey).not.toBe(first.request.idempotencyKey);
  await act(async () => second.insert('m1'));
});

it.each([
  ['name', new File(['pixels'], 'mark.png', { type: 'image/png' })],
  ['size', new File(['more pixels'], 'logo.png', { type: 'image/png' })],
])('keeps a picture that was swapped during the send for one with another %s', async (_, picture) => {
  const field = await write();
  send();
  const prompt = await sent();
  const { composer } = runtime.thread;
  await act(async () => {
    await composer.clearAttachments();
    await composer.addAttachment(picture);
  });
  await act(async () => prompt.insert('m1'));
  expect(await line()).toBeVisible();
  expect(composer.getState().attachments.map(({ file }) => file)).toEqual([picture]);
  expect(fieldText(field)).toContain('Is this the right logo?');
});

const STEERS = { id: 'claude', capabilities: { steer: true } };
it.each([
  ['waits behind', 'queue', 'running', undefined],
  ['steers', 'steer', 'running', 'steer'],
  ['waits for an answer before', 'steer', 'requires_action', undefined],
] as const)(
  '%s the running turn of a busy coordinator, as Enter does there',
  async (_, enterWhileRunning, state, delivery) => {
    start({ capabilities: { queuedPrompts: true } as MainframeCapabilities });
    useAdaptersStore.setState({ byId: { claude: STEERS as never } });
    useUiPrefs.setState({ enterWhileRunning });
    await rig.ctrl.load();
    act(() => rig.acpClient.emitUpdate(CHAT, { sessionUpdate: 'state_update', state } as never));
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

it('writes to the coordinator that replaced the one Home knew', async () => {
  fake.list.mockResolvedValue({ bots: [coordinator('n-new', null)] });
  await write();
  send();
  (await sent()).insert('m1');
  expect(await line()).toBeVisible();
  expect(fake.open).toHaveBeenCalledExactlyOnceWith(31415, 'n', 'n-new', expect.anything());
});

it('takes a shared project’s instructions and knowledge along, and sends nothing without them', async () => {
  const rules = { instructions: 'Use titles', revision: 1, entries: [{ text: 'Blue' }] };
  const transport = vi.fn().mockResolvedValue({ status: 200, body: { data: rules } });
  transport.mockRejectedValueOnce(new Error('offline'));
  const account = { transport, signal: new AbortController().signal };
  fake.bound.mockReturnValue(true);
  fake.access.mockReturnValue({ account, project: ownerProject });
  const field = await write();
  const before = fieldText(field);
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the project instructions');
  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(fieldText(field)).toBe(before);
  send();
  const prompt = await sent();
  expect(prompt.extra?._meta).toMatchObject({
    '_mainframe.dev': { turnContext: { projectInstructions: 'Use titles', projectKnowledge: ['Blue'] } },
  });
  await act(async () => prompt.insert('m1'));
});

it.each([
  ['says so when the chat no longer opens', () => {}, 1],
  ['says nothing when the person picked something else meanwhile', () => void takeTurn(), 0],
])('%s', async (_, meanwhile, times) => {
  await write();
  send();
  (await sent()).insert('m1');
  fake.opened.mockImplementationOnce(async () => (meanwhile(), false));
  fireEvent.click(await line());
  await act(async () => {});
  expect(mfToast.error).toHaveBeenCalledTimes(times);
  if (times) expect(mfToast.error).toHaveBeenCalledWith('Couldn’t open the chat');
});
