/**
 * SideChatTabBody — a session's side chat in a workspace tab (W9). It used to be
 * a panel beside or below its parent's thread.
 *
 * A side chat is never in the thread list, so `threadListItem` stays unbound and
 * its identity comes from `SideChatScopeProvider` (see `side-chat-scope`). Its
 * controller is also kept live by `useSideChatTab` while the parent is on
 * screen, so the header toggle knows its state with the tab closed.
 *
 * Closing the tab keeps the side chat. Discard, here, deletes it, and asks
 * first: it cannot be undone.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useCallback, useMemo } from 'react';
import { AuiProvider, useAui } from '@assistant-ui/react';
import { Trash2 } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { findSession, useChatTitle, useSessionItems } from '@/features/chat/orchestration/use-session-items';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { SideChatEmpty } from '@/features/side-chat/SideChatEmpty';
import { useKnowsMainChat, useSentMainChat } from '@/features/side-chat/use-main-chat-known';
import { SideChatNotice } from '@/features/side-chat/SideChatNotice';
import { SideChatScopeProvider } from '@/features/side-chat/side-chat-scope';
import { parentOfSideChat, unregisterSideChat } from '@/features/side-chat/side-chat-ids';
import { discardChat } from '@/lib/api/chats';
import { askDiscardSideChat } from '@/features/side-chat/confirm-discard-side-chat';
import { useLayoutStore } from '@/store/layout';
import { ConversationMenu } from './ConversationMenu';
import { ConversationFooter } from './ConversationFooter';
import { useChatBranch } from './use-chat-branch';
import { closeChatTab } from './conversation-tabs';
import { DraftKeeper } from './DraftKeeper';
import { useDeclareConversation } from './mounted-conversations';
import { OwnFiles } from './OwnFiles';
import { useConversationThread } from './use-conversation-thread';

function useDiscard({ chatId }: { chatId: string }) {
  const port = useDaemonPort();
  const discard = useCallback(async () => {
    if (!(await askDiscardSideChat(() => discardChat(port, chatId)))) return;
    unregisterSideChat(chatId);
    closeChatTab(chatId);
  }, [port, chatId]);
  return (
    <DropdownMenuItem data-testid={`side-chat-discard-${chatId}`} onSelect={() => void discard()}>
      <Trash2 />
      Discard side chat…
    </DropdownMenuItem>
  );
}

/** Which chat it stands beside, how much of it it knows, and the branch both work on. */
function SideChatFacts({ chatId, parentChatId }: { chatId: string; parentChatId: string }) {
  const parentTitle = useChatTitle(parentChatId);
  const sent = useSentMainChat();
  const knows = useKnowsMainChat(chatId);
  const parent = findSession(useSessionItems(), parentChatId)?.custom as SessionCustom | undefined;
  const branch = useChatBranch(parent);
  const known = sent?.until ? `knows it up to ${sent.until}` : knows ? 'knows it' : 'doesn’t see it';
  return (
    <ConversationFooter
      testId={`side-chat-footer-${chatId}`}
      title="Side chat"
      facts={[parentTitle ? `Beside “${parentTitle}”` : 'Beside the main chat', known]}
    >
      {branch && <FadeLabel className="max-w-1/3">{branch}</FadeLabel>}
    </ConversationFooter>
  );
}

export function SideChatTabBody({ chatId, active }: { chatId: string; active: boolean }) {
  const discard = useDiscard({ chatId });
  const aui = useAui();
  const controller = useChatController(chatId, useDaemonPort());
  const config = useConversationThread(controller);
  useDeclareConversation(chatId, chatId, active);
  // After a restart the registry fills from the session list; until then the session on screen is the parent.
  const sessionId = useLayoutStore((s) => s.activeSessionId);
  const parentChatId = parentOfSideChat(chatId) ?? sessionId ?? '';
  const parentTitle = useChatTitle(parentChatId);

  const scope = useMemo(() => ({ parentChatId, sideChatId: chatId }), [parentChatId, chatId]);
  return (
    <AuiProvider extends={aui} config={config}>
      <SideChatScopeProvider value={scope}>
        <DraftKeeper chatId={chatId} />
        <ConversationMenu tabId={`chat-${chatId}`}>
          {parentTitle && (
            <DropdownMenuLabel className="max-w-60">
              <FadeLabel>{`Beside “${parentTitle}”`}</FadeLabel>
            </DropdownMenuLabel>
          )}
          {discard}
        </ConversationMenu>
        <SideChatFacts chatId={chatId} parentChatId={parentChatId} />
        <SideChatNotice parentChatId={parentChatId} />
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <OwnFiles chatId={parentChatId}>
            <ChatThread variant="side" emptyState={<SideChatEmpty chatId={chatId} />} />
          </OwnFiles>
        </div>
      </SideChatScopeProvider>
    </AuiProvider>
  );
}
