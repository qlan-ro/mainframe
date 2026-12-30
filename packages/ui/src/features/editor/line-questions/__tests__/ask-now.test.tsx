/** Asking the side chat about a line, from the comment box under it. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { __resetSideChatRegistryForTests } from '@/features/side-chat/side-chat-ids';
import { useLayoutStore } from '@/store/layout';

const fakes = vi.hoisted(() => ({
  openSideChat: vi.fn(),
  remoteId: 'chat-1' as string | undefined,
  chat: { messages: [] as object[], running: false, gates: {} as object },
  sent: [] as string[],
  keys: [] as string[],
  metas: [] as object[],
  outcome: vi.fn(),
  heard: new Set<() => void>(),
}));
vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ threadListItem: { id: 'chat-1', remoteId: fakes.remoteId } }),
}));
vi.mock('@/lib/api/chats', () => ({ openSideChat: fakes.openSideChat }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => {
  let state = {};
  const read = () => ({
    messages: fakes.chat.messages,
    runState: { type: fakes.chat.running ? 'running' : 'idle' },
    interactions: { permissions: fakes.chat.gates, queued: {} },
    pendingUserMessages: {},
  });
  const refresh = () => {
    state = read();
    fakes.heard.forEach((heard) => heard());
  };
  fakes.heard.add(() => undefined);
  const controller = {
    getState: () => state,
    subscribeState: (heard: () => void) => (fakes.heard.add(heard), () => fakes.heard.delete(heard)),
    subscribeLive: () => () => undefined,
    holdActive: () => () => undefined,
    load: async () => undefined,
    sendKeyed: async (text: string, key: string, meta: object) => (
      fakes.sent.push(text),
      fakes.metas.push(meta),
      fakes.keys.push(key),
      { outcome: fakes.outcome() }
    ),
    refresh,
  };
  refresh();
  return { chatControllerRegistry: { get: () => undefined, getOrCreate: () => controller } };
});

const { CmEditorWithComments } = await import('../../inline-comments/CmEditorWithComments');
const { usePendingNotesStore } = await import('../../inline-comments/pending-notes-store');
const { chatControllerRegistry } = await import('@/features/sessions/runtime/chat-controller-registry');
const controller = chatControllerRegistry.getOrCreate('side', 1) as unknown as { refresh: () => void };

const editor = () => (
  <CmEditorWithComments
    value={'const a = 1;\nthrow new Error();\n'}
    path="src/columns.ts"
    filePath="src/columns.ts"
    language="typescript"
    readOnly
    onChange={() => {}}
  />
);
const show = () => render(editor(), { wrapper: TooltipProvider });
const field = () => screen.getByTestId('editor-comment-widget-input');
const askNow = () => screen.getByRole('button', { name: 'Ask now' });
const write = (text: string) => fireEvent.change(field(), { target: { value: text } });
const message = (id: string, role: string, text: string) => ({ id, role, content: [{ type: 'text', text }] });
const sideChat = (change: Partial<typeof fakes.chat>) =>
  act(async () => {
    Object.assign(fakes.chat, change);
    controller.refresh();
  });

async function ask(question: string) {
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add')[1]!);
  write(question);
  await act(async () => fireEvent.click(askNow()));
}

beforeEach(() => {
  __resetSideChatRegistryForTests();
  useDraftContent.setState({ byThread: {} });
  usePendingNotesStore.setState({ bySession: {} });
  useLayoutStore.setState({ run: null, activeSessionId: 'chat-1' });
  Object.assign(fakes, {
    remoteId: 'chat-1',
    sent: [],
    keys: [],
    metas: [],
    chat: { messages: [], running: false, gates: {} },
  });
  controller.refresh();
  fakes.openSideChat.mockReset().mockResolvedValue({ id: 'side' });
  fakes.outcome.mockReset().mockResolvedValue({ kind: 'inserted', messageId: 'q1' });
});

it('asks the side chat with the line, answers under it, and still takes a comment', async () => {
  const view = show();
  await ask('Why stop here?');
  expect(fakes.openSideChat).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1');
  expect(fakes.sent).toEqual([expect.stringContaining('throw new Error();')]);
  expect(fakes.sent[0]).toContain('src/columns.ts');
  expect(fakes.metas).toEqual([{ readOnly: true }]);
  expect(fakes.sent[0]).toContain('Why stop here?');
  expect(screen.getByText('The side chat is reading…')).toBeInTheDocument();
  expect(field()).toHaveValue('');
  expect(field()).toHaveFocus();
  expect(draftItemsOf('chat-1')).toEqual([]);

  const asked = message('q1', 'user', 'Why stop here?');
  await sideChat({ messages: [asked, message('a1', 'assistant', 'Customers are matched by email.')] });
  expect(screen.getByText('Customers are matched by email.')).toBeInTheDocument();
  expect(screen.queryByText('The side chat is reading…')).toBeNull();
  expect(useLayoutStore.getState().run).toBeNull();

  // Reading on in another file and coming back.
  view.unmount();
  show();
  fireEvent.click(screen.getByText('Why stop here?'));
  expect(screen.getByText('Customers are matched by email.')).toBeInTheDocument();
  write('Skip this check for an empty list.');
  fireEvent.click(screen.getByRole('button', { name: 'Add to message' }));
  expect(draftItemsOf('chat-1')).toMatchObject([{ startLine: 2, note: 'Skip this check for an empty list.' }]);
});

it('says when the side chat needs an answer of its own, and opens it', async () => {
  show();
  await ask('Why?');
  await sideChat({ running: true, gates: { g: {} } });
  fireEvent.click(screen.getByRole('button', { name: 'Open side chat' }));
  expect(useLayoutStore.getState().run?.panes[0]?.tabs[0]?.chatId).toBe('side');
});

it('keeps an answer in view while the side chat needs you for the next question', async () => {
  show();
  await ask('Why?');
  const first = [message('q1', 'user', 'Why?'), message('a1', 'assistant', 'Customers are matched by email.')];
  await sideChat({ messages: first });
  fakes.outcome.mockResolvedValue({ kind: 'inserted', messageId: 'q2' });
  write('Can it be skipped?');
  await act(async () => fireEvent.click(askNow()));
  const second = [message('q2', 'user', 'Can it be skipped?'), message('a2', 'assistant', 'Let me look.')];
  await sideChat({ messages: [...first, ...second], running: true, gates: { g: {} } });
  expect(screen.getByText('Customers are matched by email.')).toBeInTheDocument();
  expect(screen.getByText('Let me look.')).toBeInTheDocument();
  expect(screen.getAllByText('The side chat needs you')).toHaveLength(1);
});

it('asks a refused question again in its place, and never twice', async () => {
  fakes.outcome.mockResolvedValueOnce({ kind: 'uncertain', error: new Error('The worker is offline') });
  show();
  await ask('Why stop here?');
  expect(screen.getByRole('alert')).toHaveTextContent('Not answered · The worker is offline');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getAllByText('Why stop here?')).toHaveLength(1);
  expect(field()).toHaveFocus();
  expect(fakes.sent[1]).toBe(fakes.sent[0]);
  expect(fakes.keys[1]).toBe(fakes.keys[0]);
  await sideChat({
    messages: [message('q1', 'user', 'Why stop here?'), message('a1', 'assistant', 'Matched by email.')],
  });
  expect(screen.getByText('Matched by email.')).toBeInTheDocument();
});

it('shows why a question was not asked', async () => {
  fakes.openSideChat.mockRejectedValue(new Error('This chat’s folder is missing'));
  show();
  await ask('Why?');
  expect(screen.getByRole('alert')).toHaveTextContent('Not answered · This chat’s folder is missing');
  write('And now?');
  expect(askNow()).not.toHaveAttribute('aria-disabled');
});

it('offers no question before the session has started', () => {
  fakes.remoteId = undefined;
  show();
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add')[1]!);
  expect(screen.queryByRole('button', { name: 'Ask now' })).toBeNull();
});
