import { createContext, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useFindInChatStore } from '../find/find-in-chat-store';
import { useThreadMessagesSelector } from '../view-model/message-data';

export const ForkCreatedAt = createContext<number | undefined>(undefined);

export function ForkHistory({ createdAt, children }: { createdAt: number; children: (offset: number) => ReactNode }) {
  const count = useThreadMessagesSelector((messages) => {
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
  });
  const searching = useFindInChatStore((s) => s.isOpen);
  const [open, setOpen] = useState(false);
  const expanded = open || searching;
  return (
    <>
      {count > 0 && (
        <Button
          variant="ghost"
          data-testid="fork-history-toggle"
          className="my-1 text-muted-foreground"
          aria-expanded={expanded}
          disabledReason={searching ? 'Close Find to fold these messages' : undefined}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight className={expanded ? 'rotate-90' : ''} />
          {count} {count === 1 ? 'message' : 'messages'} from before the fork
        </Button>
      )}
      {children(expanded ? 0 : count)}
    </>
  );
}
