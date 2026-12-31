import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { useUnreadStore } from '@/store/unread-store';
import type { SentTo } from '../../projects/consults/exchange-anchors';
import { takeTurn } from '../../sessions/navigation-turn';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';

/** Whether something new came into the chat since the message went there. */
function useAnswered({ chatId, unreadAt }: SentTo) {
  const unread = useUnreadStore((s) => s.unread.has(chatId));
  const chat = useThreadItems().find((item) => (item.remoteId ?? item.id) === chatId);
  return unread && chat?.custom?.unreadAt !== unreadAt;
}

async function openChat(chatId: string) {
  const isCurrent = takeTurn();
  const shown = await openSessionById(chatId, isCurrent);
  if (!shown && isCurrent()) mfToast.error('Couldn’t open the chat');
}

/** Says once where a message went. The lines from before Home opened stay silent. */
export function SentNotice({ last }: { last?: { id: string; to: SentTo } }) {
  const [before] = useState(last?.id);
  return (
    <p role="status" className="sr-only">
      {last && last.id !== before && <span key={last.id}>Sent to {last.to.name}</span>}
    </p>
  );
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
        onClick={() => void openChat(to.chatId)}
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
