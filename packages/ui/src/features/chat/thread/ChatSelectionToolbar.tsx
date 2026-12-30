import { useContext, type RefObject } from 'react';
import { MessagesSquare, QuoteIcon, MessageSquarePlusIcon } from 'lucide-react';
import { useOpenSideChat } from '@/features/side-chat/use-open-side-chat';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useAui, useAuiState } from '@assistant-ui/react';
import { SelectionToolbar } from '@/components/ui/assistant-ui/quote';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { ConversationVisibility } from '../runtime/conversation-visibility';
import { useChatExtras } from '../runtime/chat-extras';
import { useAddQuote } from '../composer/draft-content/use-add-to-draft';
import { quoteSource, sourceAt, selectedMessageId } from './quote-source';
import { SelectionTask } from './SelectionTask';
import { useLinkRightClick } from './use-link-right-click';
import { useRememberCopiedSelection } from './use-remember-copy';
import { useSelectionInScope } from './use-selection-in-scope';

export function ChatSelectionToolbar({ scopeRef }: { scopeRef?: RefObject<HTMLElement | null> } = {}) {
  const aui = useAui();
  const addQuote = useAddQuote();
  const openNewThreadDraft = useOpenNewThreadDraft();
  const config = useChatExtras()?.state.chatConfig;
  const projectId = config?.projectId;
  const side = useSideChatScope();
  const port = useKnownDaemonPort();
  const inScope = useSelectionInScope(scopeRef);
  // Switching tabs keeps the selection of the tab that is now hidden.
  const visible = useContext(ConversationVisibility);
  useLinkRightClick();
  useRememberCopiedSelection();

  const handleQuote = () => {
    const text = window.getSelection()?.toString().trim();
    if (!text) return;
    const messageId = selectedMessageId(window.getSelection());
    const message = messageId && aui.thread.getState().messages.find((m) => m.id === messageId);
    addQuote(text, message ? quoteSource(message) : undefined);
    window.getSelection()?.removeAllRanges();
  };

  const handleNewSession = () => {
    const text = window.getSelection()?.toString().trim();
    if (!text) return;
    if (projectId == null) {
      console.warn('[chat-selection-toolbar] New session — source chat has no resolvable project');
      return;
    }
    void openNewThreadDraft({ projectId, prefill: text });
  };

  return (
    <SelectionToolbar.Root style={inScope && visible ? undefined : { display: 'none' }}>
      <SelectionToolbar.Action
        icon={QuoteIcon}
        label="Quote"
        data-testid="chat-selection-quote"
        onClick={handleQuote}
      />
      {!side && config?.id && <SideSelection chatId={config.id} />}
      <SelectionToolbar.Action
        icon={MessageSquarePlusIcon}
        label="New session"
        data-testid="chat-selection-new-session"
        onClick={handleNewSession}
      />
      {port !== null && projectId && !config?.noProject && (
        <SelectionTask port={port} projectId={projectId} chatId={config?.id} shown={inScope && visible} />
      )}
    </SelectionToolbar.Root>
  );
}

function SideSelection({ chatId }: { chatId: string }) {
  const main = useAuiState(
    (s) => s.threadListItem?.status === 'regular' && s.threadListItem.id === s.threads.mainThreadId,
  );
  const openSide = useOpenSideChat();
  const aui = useAui();
  if (!main) return null;
  return (
    <SelectionToolbar.Action
      icon={MessagesSquare}
      label="Side chat"
      data-testid="chat-selection-side-chat"
      onClick={() => {
        const text = window.getSelection()?.toString().trim();
        if (!text) return;
        const id = selectedMessageId(window.getSelection());
        const at = aui.thread.getState().messages.find((m) => m.id === id)?.createdAt;
        window.getSelection()?.removeAllRanges();
        void openSide(chatId, false, text, sourceAt('From the main chat', at));
      }}
    />
  );
}
