/** The card for a key a program needs. The key is made up. */
import { useEffect, useReducer } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseContinue } from '@qlan-ro/mainframe-client-core/transcript/markers/continue-message';
import { ContinuedOpener } from '@/features/chat/messages/turn/ContinuedOpener';
import { DesktopThreadComposer } from '@/features/chat/thread/DesktopThreadComposer';
import { TooltipProvider } from '@/components/ui/tooltip';
import { EnvKeyCards } from '../EnvKeyCards';
import { connect, FakeWorker } from './fake-worker';

const KEY = 'made-up-value-7431';
const shown = vi.hoisted(() => ({
  threads: { threadItems: [] as object[] },
  threadListItem: { id: 'home', remoteId: 'home' },
  thread: {
    isRunning: false,
    messages: [{ content: [{ type: 'tool-call', toolName: 'mcp__mainframe__env_key_request' }] }],
  },
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (read: (state: object) => unknown) => {
    const [, readAgain] = useReducer((times: number) => times + 1, 0);
    useEffect(() => {
      readers.add(readAgain);
      return () => void readers.delete(readAgain);
    }, []);
    return read(shown);
  },
}));

const readers = new Set<() => void>();
let worker: FakeWorker;
let refusal: object | null;
const sent: { method?: string; url: string; body?: unknown }[] = [];
beforeEach(() => {
  worker = new FakeWorker();
  connect(worker);
  sent.length = 0;
  refusal = null;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ method: init?.method, url, body: init?.body });
    if (refusal) return Response.json(refusal, { status: 409 });
    const waiting = [{ id: 'env-1', chatId: 'chat-1', name: 'POSTBOX_KEY', git: true }];
    return Response.json({ success: true, data: init?.method === 'GET' ? waiting : undefined });
  });
});
afterEach(() => vi.unstubAllGlobals());

const { messages } = shown.thread;
afterEach(() => {
  Object.assign(shown.thread, { isRunning: false, messages });
});

async function card() {
  render(<EnvKeyCards chatId="chat-1" />);
  return (await screen.findByLabelText('POSTBOX_KEY')) as HTMLInputElement;
}

it('sends the key once, hidden while it is typed, and goes', async () => {
  const field = await card();
  expect(field.type).toBe('password');
  screen.getByText(/which Git ignores/);
  fireEvent.click(screen.getByTestId('env-key-save'));
  expect(sent).toHaveLength(1);

  fireEvent.change(field, { target: { value: KEY } });
  fireEvent.click(screen.getByTestId('env-key-save'));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Key needed' })).toBeNull());
  expect(sent.slice(1)).toEqual([
    { method: 'POST', url: expect.stringMatching(/\/api\/env-keys\/env-1$/), body: JSON.stringify({ value: KEY }) },
  ]);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(KEY);
});

it('stays with the reason when the key could not be saved', async () => {
  fireEvent.change(await card(), { target: { value: KEY } });
  refusal = { success: false, code: 'env_file_refused', error: 'Git keeps .env.local in this project.' };
  await act(async () => fireEvent.click(screen.getByTestId('env-key-save')));
  await screen.findByText('Git keeps .env.local in this project.');
  expect(document.body.textContent).not.toContain(KEY);
});

it('keeps what is typed when the agent’s turn ends and the worker is asked again', async () => {
  shown.thread.isRunning = true;
  const { rerender } = render(<EnvKeyCards chatId="chat-1" />);
  fireEvent.change(await screen.findByLabelText('POSTBOX_KEY'), { target: { value: KEY } });
  shown.thread.isRunning = false;
  rerender(<EnvKeyCards chatId="chat-1" />);
  await waitFor(() => expect(sent).toHaveLength(2));
  await act(async () => {});
  expect(screen.getByLabelText('POSTBOX_KEY')).toHaveValue(KEY);
});

it('goes and says that the key is saved when only the agent could not be told', async () => {
  fireEvent.change(await card(), { target: { value: KEY } });
  const error = 'The key is saved in .env.local, but the agent didn’t go on. Tell it to continue.';
  refusal = { success: false, code: 'agent_not_told', error };
  await act(async () => fireEvent.click(screen.getByTestId('env-key-save')));
  expect(screen.queryByRole('region', { name: 'Key needed' })).toBeNull();
  expect(toast.getToasts().map((one) => 'title' in one && one.title)).toContain(error);
});

it('asks above the box of the session whose bot needs the key, and again when that bot’s chat changes', async () => {
  const bot = (updatedAt: number, hasPending = true) => ({
    id: 'chat-2',
    status: 'regular',
    title: 'Finch consult',
    custom: { askedByChatId: 'home', hasPending, updatedAt },
  });
  shown.thread.messages = [];
  const list = (threadItems: object[]) => {
    shown.threads = { threadItems };
    act(() => readers.forEach((readAgain) => readAgain()));
  };
  list([bot(1)]);
  render(<DesktopThreadComposer variant="side" readOnly />);
  fireEvent.change(await screen.findByLabelText('POSTBOX_KEY'), { target: { value: KEY } });
  expect(screen.getByRole('region', { name: 'Key needed' })).toHaveTextContent('For Finch');
  list([bot(2)]);
  await waitFor(() => expect(sent).toHaveLength(2));
  await act(async () => {});
  expect(sent.map(({ url }) => url)).toEqual(Array(2).fill(expect.stringMatching(/chatId=chat-2$/)));
  expect(screen.getByLabelText('POSTBOX_KEY')).toHaveValue(KEY);

  list([bot(3, false)]);
  expect(screen.queryByRole('region', { name: 'Key needed' })).toBeNull();
});

it('goes on without it', async () => {
  await card();
  fireEvent.click(screen.getByTestId('env-key-skip'));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Key needed' })).toBeNull());
  expect(sent[1]?.method).toBe('DELETE');
});

it.each([
  ['env', 'You filled in POSTBOX_KEY in .env.local'],
  ['env-skipped', 'You went on without POSTBOX_KEY'],
])('says in the chat what the person did (%s)', (after, text) => {
  const message = parseContinue(
    `<mainframe-continue after="${after}" at="1" by="person" key="POSTBOX_KEY">\nGo on.\n</mainframe-continue>`,
  );
  render(
    <TooltipProvider>
      <ContinuedOpener message={message!} />
    </TooltipProvider>,
  );
  expect(screen.getByTestId('chat-env-key')).toHaveTextContent(text);
});
