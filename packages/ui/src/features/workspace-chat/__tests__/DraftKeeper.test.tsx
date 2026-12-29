/**
 * DraftKeeper — an unsent message survives its tab. Run against the real
 * assistant-ui composer: the tab's own `ExternalThread`, inside a root runtime,
 * the way `use-conversation-thread` builds it, and inside the real layout too.
 */
import { useEffect, useMemo, type ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  AuiConfig,
  AuiProvider,
  ComposerPrimitive,
  ExternalThread,
  useAui,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
import { CHAT_ATTACHMENT_ADAPTER } from '@/features/chat/runtime/use-chat-thread-runtime';
import { leaveWorker } from '@/features/sessions/new-thread/draft-carry';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from '@/store/layout';
import { openChatTab } from '../conversation-tabs';
import { DraftKeeper } from '../DraftKeeper';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { serializeComposition } from '@/features/chat/composer/segments/serialize-composition';
import { prepareSideChat } from '@/features/side-chat/side-chat-context';

vi.mock('@/layout/RightColumn', () => ({ PANE_BESIDE_COLUMN: 480, RightColumn: () => null }));
vi.mock('@/layout/TitleBar', () => ({ SidebarToggle: () => null }));
vi.mock('@/layout/TitleBarWorkspace', () => ({ TitleBarWorkspace: () => null }));
vi.mock('@/layout/TitleBarActions', () => ({ TitleBarActions: () => null }));
vi.mock('@/features/chat/thread/ChatColumnHeader', () => ({ ChatColumnHeader: () => null }));
vi.mock('@/features/sessions/new-thread/ChatSurface', () => ({ ChatSurface: () => null }));
vi.mock('@/layout/surfaces/WorkspaceSurface', () => ({
  WorkspaceSurface: () => {
    const tabs = useLayoutStore((s) => s.run)?.panes.flatMap((pane) => pane.tabs) ?? [];
    return tabs.map((tab) => (tab.kind === 'chat' ? <Tab key={tab.id} chatId={tab.chatId!} /> : null));
  },
}));

import { SurfaceHost } from '@/layout/SurfaceHost';

const NO_MESSAGES: ThreadMessage[] = [];
let addFile: (file: File) => Promise<void> = async () => undefined;

function Grab() {
  const aui = useAui();
  useEffect(() => {
    addFile = (file) => aui.thread.composer().addAttachment(file);
  }, [aui]);
  return null;
}

function Tab({ chatId }: { chatId: string }) {
  const aui = useAui();
  const config = useMemo(
    () =>
      AuiConfig({
        thread: ExternalThread({
          messages: NO_MESSAGES,
          isRunning: false,
          onNew: () => undefined,
          attachmentAdapter: CHAT_ATTACHMENT_ADAPTER,
        }),
      }),
    [],
  );
  return (
    <AuiProvider extends={aui} config={config}>
      <DraftKeeper chatId={chatId} />
      <Grab />
      <ComposerPrimitive.Root>
        <ComposerPrimitive.Input aria-label="Message" />
      </ComposerPrimitive.Root>
    </AuiProvider>
  );
}

function App({ children }: { children?: ReactNode }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: NO_MESSAGES, onNew: async () => undefined });
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}
const app = (chatId?: string) => <App>{chatId && <Tab key={chatId} chatId={chatId} />}</App>;

const field = () => screen.getByLabelText<HTMLTextAreaElement>('Message');
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const reads = (text: string) => waitFor(() => expect(field().value).toBe(text));

afterEach(() => {
  cleanup(); // the unmount stashes what was typed
  for (const chatId of ['chat-1', 'chat-2', 'fork']) takeStash(chatId);
  vi.unstubAllGlobals();
});

it('brings back each chat’s own message when its tab is opened again, and nothing for one that was cleared', async () => {
  const { rerender } = render(app('chat-1'));
  type('for the first');
  rerender(app('chat-2'));
  expect(field().value).toBe('');
  type('for the second');
  rerender(app());
  expect(screen.queryByLabelText('Message')).toBeNull();
  rerender(app('chat-1'));
  await reads('for the first');
  type('');
  rerender(app('chat-2'));
  await reads('for the second');
  expect(takeStash('chat-1')).toBeUndefined();
});

it('sends a reply typed in a closed side chat under the quote it answered, not under one chosen later', async () => {
  (await prepareSideChat('parent', 'Quote A'))('fork');
  const { rerender } = render(app('fork'));
  type('reply to A');
  await act(() => addFile(new File(['x'], 'plan.txt', { type: 'text/plain' })));
  rerender(app());
  (await prepareSideChat('parent', 'Quote B'))('fork');
  rerender(app('fork'));
  await waitFor(() => expect(takeStash('fork')).toBeUndefined());
  expect(field().value).toBe('');
  const { committed, liveQuote } = useComposerSegments.getState().byThread.fork!;
  const sent = serializeComposition(committed, { quote: liveQuote!.text, text: 'reply to B' });
  expect(sent).toBe('> Quote A\n\nreply to A\n\n> Quote B\n\nreply to B');
});

it('leaves the message for the chat column, with its files', async () => {
  const { rerender } = render(app('chat-1'));
  type('see the log');
  await act(() => addFile(new File(['line'], 'build.log', { type: 'text/plain' })));
  rerender(app());
  const draft = takeStash('chat-1');
  expect(draft?.text).toBe('see the log');
  expect(draft?.attachments.map((file) => file.name)).toEqual(['build.log']);
});

it('keeps a tab’s message for its own worker when another becomes active', async () => {
  const here = getActiveDaemon();
  const { rerender } = render(app('chat-1'));
  type('for this worker');
  act(() => {
    leaveWorker('den');
    setActiveDaemon({ ...here, id: 'den' });
  });
  rerender(app());
  expect(takeStash('chat-1')).toBeUndefined();
  setActiveDaemon(here);
  rerender(app('chat-1'));
  await reads('for this worker');
});

it('takes every draft the chat column hands over, however late, under what was typed meanwhile', async () => {
  const handOff = (text: string) => act(() => handoffDraft('chat-1', { text, attachments: [] }));
  render(app('chat-1'));
  handOff('first');
  await reads('first');
  handOff('second');
  await reads('first\n\nsecond');
  type('typed here');
  handOff('third');
  await reads('typed here\n\nthird');
});

/** A fork at the widths where the split used to lose its message: too narrow for two chats, or wide enough only once the workspace made room. */
const FORK = { chatId: 'fork', role: 'fork', title: 'Fork' } as const;
const layout = () => useLayoutStore.getState();
const resize = (width: number) =>
  act(() => {
    window.innerWidth = width;
    window.dispatchEvent(new Event('resize'));
  });
async function openFork(width: number) {
  resize(width);
  render(
    <App>
      <SurfaceHost />
    </App>,
  );
  act(() => void openChatTab(FORK));
  await reads('');
  type('not sent yet');
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent',
  });
});

it('NARROW — keeps a fork’s composer while the window widens and the panel is resized', async () => {
  await openFork(820);
  const before = field();
  resize(1600);
  act(() => layout().setTopFrac(0.3));
  expect(field()).toBe(before);
  expect(field().value).toBe('not sent yet');
});

it('MID-WIDTH — keeps a fork’s message while the workspace it shares is hidden', async () => {
  layout().addRunTab({ id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' });
  await openFork(1500);
  act(() => layout().toggleSurface('workspace'));
  await waitFor(() => expect(screen.queryByLabelText('Message')).toBeNull());
  act(() => layout().toggleSurface('workspace'));
  await reads('not sent yet');
});
