import { createContext, useContext } from 'react';

/** Set around a chat opened from the Projects list, which spans workers. A plain session keeps its own title. */
export const OpenedConversation = createContext<{
  name?: string;
  /** The project of a bot, which its header names first. */
  project?: string;
  title?: string;
  subtitle: string;
  session?: { project: string; projectId: string; worker: string; chatId: string };
  /** Shows this conversation again after the person left it. */
  reopen?: () => void;
} | null>(null);

export function useReplyPlaceholder() {
  const name = useContext(OpenedConversation)?.name;
  return `Reply to ${name ?? 'Mainframe'}…`;
}
