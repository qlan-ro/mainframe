import { workerInSentence } from '@/lib/daemon/local-target';
import { useMemo } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { mfToast } from '@/lib/toast';
import { FadeLabel } from '@/components/ui/fade-label';
import { useOpenSession, type SessionRef } from '../../sessions/open-session';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';
import { askingHome, useConsultLinks } from '../placement/consult-links';
import { useActiveWorkerId, workerLabel } from '../placement/worker-client';

/** The session on this worker that asked, as the worker tells it. */
function useAskingHere(conversation: string, workerId: string) {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const threads = useThreadItems();
  const chatId = chat?.id === conversation ? chat.askedByChatId : undefined;
  if (!chat || !chatId) return;
  const title = threads.find((thread) => (thread.remoteId ?? thread.id) === chatId)?.title;
  return {
    session: { workerId, projectId: chat.projectId, chatId },
    from: title ? `“${title}”` : 'another session',
    place: 'session',
  };
}

/** In a consult: the way back to the session that asked, here or on another worker. */
export function ConsultReturn({ conversation }: { conversation: string }) {
  const workerId = useActiveWorkerId();
  const byHome = useConsultLinks((s) => s.byHome);
  const home = useMemo(() => askingHome(byHome, workerId, conversation), [byHome, workerId, conversation]);
  const here = useAskingHere(conversation, workerId);
  const openSession = useOpenSession();
  // A question from another worker is asked here through this worker's own Home, so that link comes first.
  const asked = home
    ? { session: home, from: `Home on ${workerInSentence(workerLabel(home.workerId))}`, place: 'Home' }
    : here;
  if (!asked) return null;
  const back = (session: SessionRef) =>
    openSession(session).catch((error: unknown) =>
      mfToast.error(`Couldn’t return to ${asked.place === 'Home' ? 'Home' : 'the session'}`, {
        description: error instanceof Error ? error.message : undefined,
      }),
    );
  return (
    <div className="flex items-center gap-2 px-4 py-1.5 text-meta text-muted-foreground">
      <FadeLabel>Private question from {asked.from}</FadeLabel>
      <Button
        data-testid="consult-return"
        variant="link"
        size="xs"
        className="h-auto p-0"
        onClick={() => void back(asked.session)}
      >
        <CornerUpLeft />
        Back to {asked.place}
      </Button>
    </div>
  );
}
