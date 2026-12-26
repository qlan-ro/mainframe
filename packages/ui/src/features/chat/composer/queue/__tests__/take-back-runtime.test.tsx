import {
  type ThreadMessage,
  AssistantRuntimeProvider,
  useAuiState,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { QueueTakeBack } from '@/lib/api/chats';
import { useHeldQueue } from '../held-queue-store';
import { useTakeBack } from '../use-take-back';

const takeQueued = vi.fn<(id: string) => Promise<QueueTakeBack>>();
const threads = ['a', 'b'].map((id) => ({ id, status: 'regular' as const }));
const message = (id: string) => ({
  messageId: id,
  uuid: id,
  chatId: 'a',
  content: 'instruction ' + id,
  timestamp: '2026-01-01T00:00:0' + id + 'Z',
});

vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    state: {
      chatId: useAuiState((s) => s.threadListItem.id),
      loadState: { type: 'ready' },
      interactions: { queued: {} },
    },
    takeQueued,
  }),
}));

function Field() {
  const { editQueued } = useTakeBack();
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
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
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
  view.rerender(<App id="a" />);
  await waitFor(() => expect(text()).toBe('instruction 1'));
});

it('keeps Stop order across separate withdrawals when the first reply is slow', async () => {
  const store = useHeldQueue.getState();
  store.hold('a', message('1'), { back: { state: 'asking', stopped: true } });
  render(<App id="a" />);
  await waitFor(() => expect(takeQueued).toHaveBeenCalled());
  await act(async () => store.hold('a', message('2')));
  await act(async () => reply());
  await waitFor(() => expect(text()).toBe('instruction 1\n\ninstruction 2'));
});
