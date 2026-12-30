/** ⇧⌘Enter: the message moves to the side chat, and stays in the box whenever the side chat doesn't have it. */
import {
  FIELD_MODES,
  fieldText,
  findField,
  pressKey,
  setFieldMode,
  typeInto,
} from '../../__tests__/composer-field-driver';
import { Harness } from '../../__tests__/composer-field-harness';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { AppendMessage } from '@assistant-ui/react';
import { storeDeletes, type PendingDelete } from '@/features/undo-delete/pending';
import { runners } from '@/features/undo-delete/runners';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { outboxIdOf, recordsOf, useOutbox } from '../../../outbox/outbox';
import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';

const fakes = vi.hoisted(() => ({
  openSideChat: vi.fn(),
  main: vi.fn(),
  sent: [] as { chat: string; message: AppendMessage }[],
  toast: vi.fn(),
}));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));
vi.mock('@/lib/api/chats', () => ({ openSideChat: fakes.openSideChat }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: fakes.toast, info: fakes.toast } }));
vi.mock('@/features/side-chat/side-chat-context', () => ({ mainQuote: fakes.main }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: {
    get: () => undefined,
    getOrCreate: (chat: string) => ({
      sendMessage: async (message: AppendMessage) => void fakes.sent.push({ chat, message }),
    }),
  },
}));

const onNew = vi.fn();
const bodies = () => fakes.sent.map(({ message }) => (message.content[0] as { text: string }).text);

beforeEach(() => {
  vi.clearAllMocks();
  fakes.sent = [];
  fakes.openSideChat.mockResolvedValue({ id: 'side' });
  fakes.main.mockResolvedValue(null);
  useOutbox.setState({ records: [] });
  useDraftContent.setState({ byThread: {} });
});
afterEach(() => setFieldMode('textarea'));

async function write(text: string, running = true) {
  render(
    <DaemonPortProvider port={31415}>
      <Harness started running={running} onNew={onNew} />
    </DaemonPortProvider>,
  );
  const field = await findField();
  typeInto(field, text);
  return field;
}
const askSide = (field: HTMLElement) => pressKey(field, 'Enter', { shiftKey: true, metaKey: true });

it.each(FIELD_MODES)('sends the %s field to the side chat, with what the main chat said so far', async (mode) => {
  setFieldMode(mode);
  fakes.main.mockResolvedValue({ quote: 'The main chat so far\n\nAdd the index.' });
  const field = await write('Would it work offline?');
  askSide(field);
  await waitFor(() => expect(fieldText(field)).toBe(''));
  expect(fakes.sent.map(({ chat }) => chat)).toEqual(['side']);
  expect(bodies()).toEqual(['> The main chat so far\n> \n> Add the index.\n\nWould it work offline?']);
  // The outbox holds it for the side chat, should the send fail.
  expect(recordsOf('side').map(({ id }) => id)).toEqual([outboxIdOf(fakes.sent[0]!.message)]);
  expect(onNew).not.toHaveBeenCalled();
});

it('takes the main chat along that waits unsent in the side chat’s own box, and leaves the rest there', async () => {
  const quote = (text: string) => ({ kind: 'quote' as const, quote: text, note: '' });
  useDraftContent.getState().add('side', [quote('The main chat so far\n\nEarlier.'), quote('Mine')]);
  const field = await write('Why?');
  askSide(field);
  await waitFor(() => expect(bodies()).toEqual(['> The main chat so far\n> \n> Earlier.\n\nWhy?']));
  expect(draftItemsOf('side')).toMatchObject([{ quote: 'Mine' }]);
});

it('keeps the message when the side chat does not open, or when it changed meanwhile', async () => {
  fakes.openSideChat.mockRejectedValueOnce(new Error('No connection'));
  const field = await write('Would it work');
  askSide(field);
  await waitFor(() => expect(fakes.toast).toHaveBeenCalledOnce());
  expect(fieldText(field)).toBe('Would it work');

  let open!: (chat: object) => void;
  fakes.openSideChat.mockReturnValueOnce(new Promise((resolve) => (open = resolve)));
  askSide(field);
  await waitFor(() => expect(fakes.openSideChat).toHaveBeenCalledTimes(2));
  typeInto(field, ' offline?');
  await act(async () => open({ id: 'side' }));
  await waitFor(() => expect(fakes.toast).toHaveBeenCalledTimes(2));
  expect(fieldText(field)).toBe('Would it work offline?');
  expect(fakes.sent).toEqual([]);
  expect(recordsOf('side')).toEqual([]);
});

it('sends to a new side chat, not to the one that is being discarded', async () => {
  let current = 'discarded';
  fakes.openSideChat.mockImplementation(async () => ({ id: current }));
  vi.spyOn(runners, 'side-chat').mockImplementation(async () => void (current = 'new'));
  const field = await write('Why?');
  const chat = { id: 'd', kind: 'side-chat', worker: 'local', scope: 'thread-1', key: 'discarded', title: 'Side chat' };
  storeDeletes([{ ...chat, verb: 'Discarded', due: Date.now() + 10_000 } as PendingDelete]);
  onTestFinished(() => storeDeletes([]));
  askSide(field);
  await waitFor(() => expect(fakes.sent.map((sent) => sent.chat)).toEqual(['new']));
});

it('names it on the arrow, also while nothing runs', async () => {
  await write('Why?', false);
  act(() => screen.getByRole('button', { name: 'Send' }).focus());
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Ask in the side chat⇧⌘↵');
});
