import { workerInSentence } from '@/lib/daemon/local-target';
import { useMemo } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { mfToast } from '@/lib/toast';
import { FadeLabel } from '@/components/ui/fade-label';
import { watchTurn, type SessionRef } from '../../sessions/navigation-turn';
import { useOpenSession } from '../../sessions/open-session';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';
import { askingHome, useConsultLinks } from '../placement/consult-links';
import { useActiveWorkerId, workerApi, workerLabel } from '../placement/worker-client';

/** The session on this worker that asked, as the worker tells it. */
function useAskingHere(conversation: string, workerId: string) {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const threads = useThreadItems();
  const chatId = chat?.id === conversation ? chat.askedByChatId : undefined;
  if (!chat || !chatId) return;
  const asker = threads.find((thread) => (thread.remoteId ?? thread.id) === chatId);
  // A bot without a project answers outside the project it was asked in, so only the asking session knows that one.
  const find = async (): Promise<SessionRef> => {
    const listed = asker?.custom?.projectId as string | undefined;
    const projectId = listed ?? (await (await workerApi(workerId)).chat(chatId)).projectId;
    return { workerId, projectId, chatId };
  };
  return { find, from: asker?.title ? `“${asker.title}”` : 'another session', place: 'session' };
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
    ? { find: async () => home, from: `Home on ${workerInSentence(workerLabel(home.workerId))}`, place: 'Home' }
    : here;
  if (!asked) return null;
  async function back({ find, place }: NonNullable<typeof asked>) {
    const nothingPicked = watchTurn();
    try {
      const session = await find();
      if (nothingPicked()) await openSession(session);
    } catch (error) {
      mfToast.error(`Couldn’t return to ${place === 'Home' ? 'Home' : 'the session'}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }
  return (
    <div className="flex items-center gap-2 px-4 py-1.5 text-meta text-muted-foreground">
      <FadeLabel>Private question from {asked.from}</FadeLabel>
      <Button data-testid="consult-return" variant="outline" size="xs" onClick={() => void back(asked)}>
        <CornerUpLeft />
        Back to {asked.place}
      </Button>
    </div>
  );
}
