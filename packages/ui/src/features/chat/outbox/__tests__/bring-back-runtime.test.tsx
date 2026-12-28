/** A message on its way back reaches the message box of its own session, over the real composer runtime. */
import {
  type ThreadMessage,
  AssistantRuntimeProvider,
  useAuiState,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { QueueTakeBack } from '@/lib/api/chats';
import { recordsOf } from '../outbox';
import { useBringBack } from '../use-bring-back';
import { hold, resetOutbox } from './outbox-kit';

const takeQueued = vi.fn<(id: string) => Promise<QueueTakeBack>>();
const threads = ['a', 'b'].map((id) => ({ id, status: 'regular' as const }));
const message = (id: string): QueuedMessageRef => ({
  messageId: id,
  uuid: id,
  chatId: 'a',
  content: 'instruction ' + id,
  timestamp: `2026-01-01T00:00:0${id}Z`,
});

vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    port: 1,
    queued: {},
    state: { chatId: useAuiState((s) => s.threadListItem.id), loadState: { type: 'ready' } },
    takeQueued,
    askBack: async (ref: QueuedMessageRef) => hold('a', ref, { state: 'asking' }),
  }),
}));

function Field() {
  const { editQueued } = useBringBack();
  const text = useAuiState((s) => s.composer.text);
  return (
    <>
      <button onClick={() => editQueued(message('1'))}>Edit</button>
      <output>{text}</output>
    </>
  );
}

function App({ id }: { id: string }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages: [],
    onNew: async () => {},
    adapters: { threadList: { threadId: id, threads, onSwitchToThread: () => {} } },
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Field />
    </AssistantRuntimeProvider>
  );
}

const text = () => screen.getByRole('status').textContent;
let reply: () => void;
beforeEach(() => {
  resetOutbox();
  takeQueued.mockReset().mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        reply = () => resolve({ outcome: 'cancelled', message: message('1') });
      }),
  );
});

it('collects a late edit only in the session that requested it', async () => {
  const view = render(<App id="a" />);
  fireEvent.click(screen.getByText('Edit'));
  await waitFor(() => expect(takeQueued).toHaveBeenCalled());
  view.rerender(<App id="b" />);
  await act(async () => reply());
  expect(text()).toBe('');
  expect(recordsOf('a')).toMatchObject([{ state: 'returned', message: { text: 'instruction 1' } }]);
  view.rerender(<App id="a" />);
  await waitFor(() => expect(text()).toBe('instruction 1'));
});

it('keeps Stop order across separate withdrawals when the first reply is slow', async () => {
  hold('a', message('1'), { state: 'asking', stopped: true });
  render(<App id="a" />);
  await waitFor(() => expect(takeQueued).toHaveBeenCalled());
  await act(async () => void hold('a', message('2'), { stopped: true }));
  await act(async () => reply());
  await waitFor(() => expect(text()).toBe('instruction 1\n\ninstruction 2'));
});
