import { createContext, useContext, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useFindInChatStore } from '../find/find-in-chat-store';
import { useThreadMessagesSelector } from '../view-model/message-data';

interface Fork {
  createdAt: number;
  open: boolean;
  setOpen: (open: boolean) => void;
}

const ForkContext = createContext<Fork | null>(null);

/** The index of the first message after the fork; 0 when nothing stands before it. */
export const FirstAfterFork = createContext(0);

/** Marks the chat inside as a fork, whose messages from before `createdAt` fold. */
export function ForkScope({ createdAt, children }: { createdAt: number | undefined; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <ForkContext.Provider value={createdAt ? { createdAt, open, setOpen } : null}>{children}</ForkContext.Provider>
  );
}

function countBefore(messages: readonly TranscriptMessage[], createdAt: number): number {
  let firstNew = -1;
  for (const [index, message] of messages.entries()) {
    const time = message.createdAt.getTime();
    if (!(time > 0)) return 0;
    if (time < createdAt) {
      if (firstNew !== -1) return 0;
    } else if (firstNew === -1) {
      if (message.role !== 'user') return 0;
      firstNew = index;
    }
  }
  return Math.max(0, firstNew);
}

function useFork() {
  const fork = useContext(ForkContext);
  const count = useThreadMessagesSelector((messages) => (fork ? countBefore(messages, fork.createdAt) : 0));
  const searching = useFindInChatStore((s) => s.isOpen);
  const expanded = !!fork?.open || searching;
  return { fork, count, searching, expanded };
}

/** Whether the start of the conversation is out of sight behind the fold. */
export function useForkFolded(): boolean {
  const { count, expanded } = useFork();
  return count > 0 && !expanded;
}

export function ForkHistory({ children }: { children: (offset: number) => ReactNode }) {
  const { fork, count, searching, expanded } = useFork();
  return (
    <FirstAfterFork.Provider value={count}>
      {count > 0 && (
        <Button
          variant="ghost"
          data-testid="fork-history-toggle"
          className="my-1 -ml-2 px-2 font-normal text-muted-foreground"
          aria-expanded={expanded}
          disabledReason={searching ? 'Close Find to fold these messages' : undefined}
          onClick={() => fork?.setOpen(!fork.open)}
        >
          {count} {count === 1 ? 'message' : 'messages'} from before the fork
          <ChevronRight className={expanded ? 'rotate-90' : ''} />
        </Button>
      )}
      {children(expanded ? 0 : count)}
    </FirstAfterFork.Provider>
  );
}
