import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { openSessionById } from '@/lib/session-nav';
import { useUnreadStore } from '@/store/unread-store';
import type { SentTo } from '../../projects/consults/exchange-anchors';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';

/** Whether something new came into the chat since the message went there. */
function useAnswered({ chatId, unreadAt }: SentTo) {
  const unread = useUnreadStore((s) => s.unread.has(chatId));
  const chat = useThreadItems().find((item) => (item.remoteId ?? item.id) === chatId);
  return unread && chat?.custom?.unreadAt !== unreadAt;
}

/** In Home, in place of a message that went to a coordinator. `latest`: only the last one to a chat shows its answer. */
export function SentLine({ to, latest }: { to: SentTo; latest: boolean }) {
  const answered = useAnswered(to) && latest;
  return (
    <div className="flex min-w-0 justify-end">
      <Button
        variant="ghost"
        size="xs"
        data-testid={`home-sent-${to.chatId}`}
        className="-mr-2 min-w-0 shrink font-normal text-muted-foreground"
        onClick={() => void openSessionById(to.chatId)}
      >
        {answered && (
          <>
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent-fill" />
            <span className="sr-only">Unread</span>
          </>
        )}
        <FadeLabel>Sent to {to.name}</FadeLabel>
        <ArrowUpRight />
      </Button>
    </div>
  );
}
