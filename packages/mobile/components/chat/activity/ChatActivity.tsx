import { useState, type ReactNode } from 'react';
import { useActiveTasks } from './useActiveTasks';
import { useChatsStore } from '../../../store/chats';
import { useTranscriptHost } from '../embed/TranscriptHost';
import { Drawer } from './ComposerTray';
import { HiddenResults } from './hidden-results';

interface Props {
  chatId: string;
  /** The chat takes messages, so its queue shows too. */
  writable: boolean;
  children: ReactNode;
}

/** The drawer of a chat, while anything runs or waits in it. */
export function ChatActivity({ chatId, writable, children }: Props) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const { open } = useActiveTasks(chatId);
  const outbox = useChatsStore((s) => s.chats.find((c) => c.id === chatId)?.agentOutbox) ?? [];
  const { state } = useTranscriptHost();
  const queued = writable && state.chatId === chatId ? state.queueRows.length + state.heldRows.length : 0;
  const results = outbox.some(
    (entry) => !entry.systemOriginated || (entry.delivery === 'stalled' && !hidden.has(entry.entryId)),
  );
  if (open.length === 0 && queued === 0 && !results) return null;
  return (
    <HiddenResults.Provider value={{ hidden, setHidden }}>
      <Drawer>{children}</Drawer>
    </HiddenResults.Provider>
  );
}
