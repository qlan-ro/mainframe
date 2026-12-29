import { ConversationMenuSlot } from '../ConversationMenu';
/**
 * SideChatTabBody — the side chat in its workspace tab: the identity its thread
 * reads, and the one action that deletes it, which asks first.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useLayoutStore } from '@/store/layout';
import { onSurfaceIntent } from '@/store/surface-intents';

vi.mock('@assistant-ui/react', () => ({
  AuiProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  useAui: () => ({}),
  useAuiState: (select: (s: unknown) => unknown) =>
    select({
      thread: { messages: [] },
      threads: {
        threadItems: [
          {
            id: 'parent-1',
            title: 'Fix the parser',
            custom: { projectId: 'p1', worktreePath: '/wt/parent', branchName: 'coupons' },
          },
        ],
      },
    }),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p1', path: '/proj' }] }),
}));
const discardChat = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock('@/lib/api/chats', () => ({ discardChat: (...args: unknown[]) => discardChat(...args) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({}) },
}));
vi.mock('../use-conversation-thread', () => ({ useConversationThread: () => ({}) }));
vi.mock('../DraftKeeper', () => ({
  DraftKeeper: ({ chatId }: { chatId: string }) => <div data-testid={`keeper-${chatId}`} />,
}));
vi.mock('@/features/side-chat/SideChatNotice', () => ({
  SideChatNotice: ({ parentChatId }: { parentChatId: string }) => <div data-testid={`notice-${parentChatId}`} />,
}));
vi.mock('@/features/chat/thread/ChatThread', async () => {
  const { useSideChatScope } = await import('@/features/side-chat/side-chat-scope');
  const { useOpenFile } = await import('@/features/chat/tools/chat-tool-context');
  return {
    ChatThread: ({ variant }: { variant?: string }) => {
      const scope = useSideChatScope();
      const { openFile } = useOpenFile();
      return (
        <button type="button" data-testid="thread" onClick={() => openFile('src/a.ts')}>
          {`${variant}:${scope?.parentChatId}:${scope?.sideChatId}`}
        </button>
      );
    },
  };
});

import {
  __resetSideChatRegistryForTests,
  isRegisteredSideChatId,
  registerSideChat,
} from '@/features/side-chat/side-chat-ids';
import { SideChatTabBody } from '../SideChatTabBody';

const open = () => useLayoutStore.getState().run?.panes.flatMap((p) => p.tabs.map((t) => t.chatId)) ?? [];

function show() {
  render(
    <TooltipProvider>
      <ConversationMenuSlot tabId="chat-side-1" />
      <SideChatTabBody chatId="side-1" active />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  discardChat.mockReset().mockResolvedValue(undefined);
  __resetSideChatRegistryForTests();
  registerSideChat('side-1', 'parent-1');
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent-1',
  });
  useLayoutStore
    .getState()
    .addRunTab({ id: 'chat-side-1', kind: 'chat', title: 'Side chat', chatId: 'side-1', role: 'side' });
});

it.each([true, false])('is the side chat of its parent, whose files it opens, the list naming it: %s', (registered) => {
  // Until the list names the side chat, the session on screen is its parent.
  if (!registered) __resetSideChatRegistryForTests();
  const paths: string[] = [];
  const stop = onSurfaceIntent((intent) => intent.type === 'open-file' && paths.push(intent.path));
  show();
  expect(screen.getByTestId('thread')).toHaveTextContent('side:parent-1:side-1');
  fireEvent.keyDown(screen.getByTestId('workspace-actions-chat-side-1'), { key: 'Enter' });
  expect(screen.getByTestId('side-chat-footer-side-1')).toHaveTextContent(
    'Beside “Fix the parser”·doesn’t see itcoupons',
  );
  expect(screen.getByTestId('keeper-side-1')).toBeInTheDocument();
  expect(screen.getByTestId('notice-parent-1')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('thread'));
  stop();
  expect(paths).toEqual(['/wt/parent/src/a.ts']);
});

it('is deleted with its tab by Discard alone, once confirmed and done', async () => {
  const failed = vi.fn();
  const discard = async (ok: boolean) => {
    fireEvent.keyDown(screen.getByTestId('workspace-actions-chat-side-1'), { key: 'Enter' });
    fireEvent.click(screen.getByTestId('side-chat-discard-side-1'));
    const asked = discardChat.mock.calls.length;
    // As the dialog does: the question stays open until the deletion is through.
    const { pending, resolve } = useConfirmBridge.getState();
    await act(async () => (ok ? pending?.action?.().then(() => resolve(true), failed) : resolve(false)));
    return discardChat.mock.calls.slice(asked);
  };
  show();
  expect(await discard(false)).toEqual([]);
  expect(open()).toEqual(['side-1']);

  discardChat.mockRejectedValueOnce(new Error('daemon is away'));
  expect(await discard(true)).toEqual([[31415, 'side-1']]);
  expect(failed).toHaveBeenCalledExactlyOnceWith(new Error('daemon is away'));
  expect(useConfirmBridge.getState().pending?.title).toBe('Discard this side chat?');
  act(() => useConfirmBridge.getState().resolve(false));
  expect(open()).toEqual(['side-1']);
  expect(isRegisteredSideChatId('side-1')).toBe(true);

  expect(await discard(true)).toEqual([[31415, 'side-1']]);
  expect(open()).toEqual([]);
  expect(isRegisteredSideChatId('side-1')).toBe(false);
  expect(discardChat).toHaveBeenCalledTimes(2);
});
