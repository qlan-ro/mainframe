import { createContext, useContext, useId, useMemo, type ReactNode } from 'react';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useChatExtras } from '../../runtime/chat-extras';
import { ChatFileBasesContext } from '../../tools/chat-file-bases';

export interface TranscriptScope {
  rootThreadId: string;
  chatId?: string;
  messageId?: string;
  ancestors: readonly string[];
  pendingToolIds: ReadonlySet<string>;
  /** Whether these messages' work can still be going. Left out: yes. */
  live?: boolean;
  /** The agent whose steps these are was stopped. */
  cancelled?: boolean;
  /** The saved sub-agent whose transcript these rows are; its tool results and images live there. */
  subagentId?: string;
}
const empty: TranscriptScope = { rootThreadId: '', ancestors: [], pendingToolIds: new Set() };
const Context = createContext<TranscriptScope>(empty);
export const TranscriptScopeProvider = Context.Provider;
export const useTranscriptScope = () => useContext(Context);

export function RootTranscriptScope({ children }: { children: ReactNode }) {
  const threadId = useSideAwareThreadId();
  const extras = useChatExtras();
  const fallback = useId();
  const chatId = extras?.state.chatId;
  const permissions = extras?.permissions;
  const pendingToolIds = useMemo(
    () =>
      new Set(
        Object.values(permissions ?? {}).flatMap((entry) => (entry.request.toolUseId ? [entry.request.toolUseId] : [])),
      ),
    [permissions],
  );
  const value = useMemo(
    () => ({
      rootThreadId: threadId ?? chatId ?? fallback,
      chatId,
      ancestors: [],
      pendingToolIds,
    }),
    [threadId, chatId, fallback, pendingToolIds],
  );
  const given = useContext(ChatFileBasesContext);
  // A chat without a project: its file paths leave the transcript absolute.
  const chat = extras?.state.chatConfig;
  const folder = chat?.noProject ? (chat.worktreePath ?? chat.scratchPath ?? chat.boundProjectPath) : undefined;
  const bases = useMemo(() => given ?? (folder ? { worktreePath: folder } : null), [given, folder]);
  return (
    <TranscriptScopeProvider value={value}>
      <ChatFileBasesContext.Provider value={bases}>{children}</ChatFileBasesContext.Provider>
    </TranscriptScopeProvider>
  );
}

/**
 * Rows read from a saved sub-agent's own transcript. Left out, the rows are the
 * chat's own (or an enclosing sub-agent's, when that one is passed through).
 */
export function SubagentTranscriptScope({ subagentId, children }: { subagentId?: string; children: ReactNode }) {
  const parent = useTranscriptScope();
  const value = useMemo(() => ({ ...parent, subagentId }), [parent, subagentId]);
  return <TranscriptScopeProvider value={value}>{children}</TranscriptScopeProvider>;
}

export interface NestedScope {
  messageId: string;
  toolCallId: string;
  /** Whether the agent whose transcript this is still works. */
  live: boolean;
  /** It is known to have been stopped. */
  cancelled: boolean;
  /** A delegated task's own chat, and the requests pending in it. A sub-agent's are its parent's. */
  chatId?: string;
  pendingToolIds?: ReadonlySet<string>;
}

export function NestedTranscriptScope({
  messageId,
  toolCallId,
  live,
  cancelled,
  chatId,
  pendingToolIds,
  children,
}: NestedScope & { children: ReactNode }) {
  const parent = useTranscriptScope();
  const value = useMemo(
    () => ({
      ...parent,
      live,
      cancelled,
      chatId: chatId ?? parent.chatId,
      subagentId: chatId ? undefined : parent.subagentId,
      pendingToolIds: pendingToolIds ?? parent.pendingToolIds,
      ancestors: [...parent.ancestors, JSON.stringify([messageId, toolCallId])],
    }),
    [parent, messageId, toolCallId, live, cancelled, chatId, pendingToolIds],
  );
  return <TranscriptScopeProvider value={value}>{children}</TranscriptScopeProvider>;
}
