/**
 * The ordinary transcript composer, with a note while the chat is offered to
 * someone. The note stands alone while the accepted chat is on its way. Once
 * the source worker confirms a committed move, a read-only marker takes its
 * place: it opens the continuation, or names who took the chat over.
 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Button } from '@/components/ui/button';
import { BottomStrip } from '../chat/composer/strips/BottomStrip';
import { useChatExtras } from '../chat/runtime/chat-extras';
import { DesktopThreadComposer } from '../chat/thread/DesktopThreadComposer';
import type { ChatThreadVariant } from '../chat/thread/TranscriptThread';
import { isWorkspace } from '../project-workers/workspace-access';
import { useGranted } from '../project-workers/use-workspaces';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useKnownLabel } from './worker-identity';
import { ReviewCheckout } from './ReviewCheckout';
import { connectDestination, linkDestination } from './destinations';
import { recoverMove } from './move-flow';
import { openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
import { useAcceptedOffers } from './accepted-offers';
import { OfferBanner } from './OfferBanner';
import { movedToMember } from './person-transfer';
import { memberName } from './offers';
import { useMembers } from './use-members';
import { useChatOffer } from './use-chat-offer';
import { useOpenChat } from './use-open-chat';
import { pendingMoves, rememberMove, sourceMoves, useMoveStatus } from './status';

function useRecovery(chatId: string | undefined, localId: string | undefined) {
  useEffect(() => {
    if (!chatId || !localId) return;
    const workerId = getActiveDaemon().id;
    let stopped = false;
    let checking = false;
    let timer: ReturnType<typeof setTimeout>;
    const current = () => !stopped && getActiveDaemon().id === workerId;
    async function check(id: string, project: string) {
      if (!current() || checking) return;
      clearTimeout(timer);
      checking = true;
      for (const record of pendingMoves(id)) {
        if (!current()) break;
        const destination = async () => {
          if (!current()) throw new Error('The active worker changed.');
          const dest = await linkDestination(record.workerId, project);
          const client = await connectDestination(dest);
          if (client.linkId !== record.workerId) {
            client.close();
            throw new Error('The destination worker changed.');
          }
          return {
            discard: (...args: Parameters<typeof client.moves.discard>) =>
              client.moves.discard(...args).finally(client.close),
          };
        };
        try {
          const link = await recoverMove(record, sourceMoves(), destination, moveRecords);
          if (link && current()) rememberMove(id, link);
        } catch {
          continue;
        }
      }
      checking = false;
      if (current() && pendingMoves(id).length) timer = setTimeout(() => void check(id, project), 5000);
    }
    const refresh = () => void check(chatId, localId);
    const unsubscribe = moveRecords.subscribe(refresh);
    refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [chatId, localId]);
}

function ProjectWorkerLabel({ localId, workerId }: { localId: string; workerId: string }) {
  const granted = useGranted(localId);
  return granted?.workers.find((worker) => 'workspace:' + worker.workspaceId === workerId)?.name ?? 'a project worker';
}

/** An original that a chat elsewhere already stands for leads there by itself, as long as its worker answers. */
function useFollow(replaced: boolean, ready: boolean, open: (quiet: boolean) => Promise<void>) {
  const [follows] = useState(replaced);
  const followed = useRef(false);
  const openNow = useEffectEvent(open);
  useEffect(() => {
    if (!follows || !ready || followed.current) return;
    followed.current = true;
    void openNow(true);
  }, [follows, ready]);
}

function MovedNote({ link, chat }: { link: MoveLink; chat: Chat }) {
  const label = useKnownLabel(link.workerId);
  const { ready, busy, changed, dismiss, open, confirm } = useOpenChat<MoveLink>((moved, change, reviewed) =>
    openContinuation(moved, chat, change, reviewed),
  );
  useFollow(chat.moved?.chatId != null, ready, (quiet) => open(link, undefined, quiet));
  return (
    <div
      data-testid="session-moved-note"
      className="flex items-center justify-center gap-3 py-2 text-xs text-muted-foreground"
    >
      {changed && <ReviewCheckout change={changed} close={dismiss} confirm={confirm} busy={busy} />}
      <span>
        Continued on{' '}
        {isWorkspace(link.workerId) ? (
          <ProjectWorkerLabel localId={chat.projectId} workerId={link.workerId} />
        ) : (
          (label ?? 'another worker')
        )}{' '}
        · This original is read-only
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={!ready}
        onClick={() => void open(link)}
        data-testid="session-moved-open"
      >
        <ArrowRightLeft />
        {busy ? 'Opening…' : 'Open chat'}
      </Button>
    </div>
  );
}

function HandedOffNote({ localId, member }: { localId: string; member: string }) {
  const members = useMembers(localId);
  return (
    <p data-testid="session-handed-off-note" className="py-2 text-center text-xs text-muted-foreground">
      {members ? memberName(members, member) : 'Someone in the project'} took this chat over · This original is
      read-only
    </p>
  );
}

function ReadOnly({ note }: { note: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-col">
      {note}
      <BottomStrip fixed />
    </div>
  );
}

export function MoveAwareComposer(props: { variant: ChatThreadVariant; readOnly: boolean }) {
  const chat = useChatExtras()?.state.chatConfig;
  const chatId = props.variant === 'main' && !props.readOnly ? chat?.id : undefined;
  useRecovery(chatId, chat?.projectId);
  const link = useMoveStatus(chatId);
  const sent = useChatOffer(chatId, chat?.projectId);
  const accepted = useAcceptedOffers((s) => (sent ? s.byOffer[sent.offer.id]?.prepared : undefined));
  const taken = sent?.offer.status === 'completed' ? sent.offer.recipientId : link && movedToMember(link);
  if (chat && taken) return <ReadOnly note={<HandedOffNote localId={chat.projectId} member={taken} />} />;
  if (link && chat) return <ReadOnly note={<MovedNote key={link.moveId} link={link} chat={chat} />} />;
  const offer = sent && chat && (
    <OfferBanner key={sent.offer.id} sent={sent} chatId={chat.id} localId={chat.projectId} />
  );
  if (sent?.offer.status === 'accepted' && accepted?.state === 'ready') return <ReadOnly note={offer} />;
  return (
    <>
      {offer}
      <DesktopThreadComposer {...props} />
    </>
  );
}
