import { createContext, useContext } from 'react';

/** The chat whose transcript renders these cards — the full-output route and retained card state are addressed per chat. */
export const ChatScopeContext = createContext<string | undefined>(undefined);
export const ToolResultChatProvider = ChatScopeContext.Provider;
export const useChatScopeId = () => useContext(ChatScopeContext);
