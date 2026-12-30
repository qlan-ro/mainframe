// @vitest-environment jsdom
/** A jump to a message far above opens a window of history, in a workspace tab as in the chat column. */
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));

import {
  AssistantRuntimeProvider,
  AuiProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { getChat } from '@/lib/api/chats';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { CHAT_ID, flushMicrotasks, makeChat, makeController } from '@/features/chat/controller/__tests__/acp-test-kit';
import { useConversationThread } from '../use-conversation-thread';

const said = (id: string, sessionUpdate: 'user_message' | 'agent_message') =>
  ({
    sessionUpdate,
    messageId: id,
    content: [{ type: 'text', text: `words of ${id}` }],
    _meta: { '_mainframe.dev': { containerId: id } },
  }) as SessionUpdate;

const Said = () => (
  <MessagePrimitive.Root>
    <MessagePrimitive.Parts />
  </MessagePrimitive.Root>
);
function Tab({ controller }: { controller: AcpChatController }) {
  const config = useConversationThread(controller);
  return (
    <AuiProvider extends={useAui()} config={config}>
      <ThreadPrimitive.Messages components={{ Message: Said }} />
    </AuiProvider>
  );
}
function App({ controller }: { controller: AcpChatController }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: [], onNew: async () => undefined });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Tab controller={controller} />
    </AssistantRuntimeProvider>
  );
}

beforeEach(() => useUiPrefs.setState({ transcriptScroller: 'plain', historyTurns: 2 }));

it('shows the messages around a match that was not loaded, then the newest ones again', async () => {
  vi.mocked(getChat).mockResolvedValue(makeChat());
  const { ctrl, acpClient } = makeController(CHAT_ID, { capabilities: { windowedHistory: true, historyAround: true } });
  acpClient.nextResumeMeta = { history: { hasMore: true, floorItemId: 'u9' } } as never;
  await ctrl.load();
  acpClient.emitUpdate(CHAT_ID, said('u9', 'user_message'));
  acpClient.emitUpdate(CHAT_ID, said('a9', 'agent_message'));
  acpClient.historyAround = vi.fn().mockResolvedValue({
    ...{ updates: [said('u2', 'user_message'), said('a2', 'agent_message')], hasBefore: true, hasAfter: true },
    ...{ firstItemId: 'u2', lastItemId: 'a2', targetItemId: 'a2' },
  }) as never;
  render(<App controller={ctrl} />);
  expect(screen.getByText('words of a9')).toBeVisible();

  await act(async () => void (await ctrl.loadEarlier('a2')));
  expect(screen.getByText('words of a2')).toBeVisible();
  expect(screen.queryByText('words of a9')).toBeNull();

  await act(async () => {
    ctrl.returnToTail();
    await flushMicrotasks();
  });
  expect(screen.getByText('words of a9')).toBeVisible();
  expect(screen.queryByText('words of a2')).toBeNull();
});
