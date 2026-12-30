/**
 * The ordinary transcript composer, with a note while the chat is offered to
 * someone. The note stands alone while the accepted chat is on its way, as
 * the line about a running move does. Once the source worker confirms a
 * committed move, a read-only marker takes its place: it opens the
 * continuation, or names who took the chat over.
 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Button } from '@/components/ui/button';
import { BottomStrip } from '../chat/composer/strips/BottomStrip';
import { LeftMessages } from '../chat/composer/unsent/UnsentNotices';
import { useChatExtras } from '../chat/runtime/chat-extras';
import { DesktopThreadComposer } from '../chat/thread/DesktopThreadComposer';
import type { ChatThreadVariant } from '../chat/thread/TranscriptThread';
import { isWorkspace } from '../project-workers/workspace-access';
import { useGranted } from '../project-workers/use-workspaces';
import { useKnownLabel } from './worker-identity';
import { ReviewCheckout } from './ReviewCheckout';
import { MoveFailedLine, MovingLine, problemText } from './MoveLines';
import { isUnderWay, useMove, useWatchedChat } from './moves';
import { openContinuation } from './open-continuation';
import type { Problem } from './review-rules';
import { useAcceptedOffers } from './accepted-offers';
import { OfferBanner } from './OfferBanner';
import { movedToMember } from './person-transfer';
import { memberName } from './offers';
import { useMembers } from './use-members';
import { useChatOffer } from './use-chat-offer';
import { useOpenChat } from './use-open-chat';
import { useMoveStatus } from './status';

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

/** `held` keeps the chat from opening there by itself. */
function MovedNote({ link, chat, held }: { link: MoveLink; chat: Chat; held?: Problem }) {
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
        · {held ? problemText(held) : 'This original is read-only'}
      </span>
      <Button
        size="xs"
        variant="outline"
        busy={busy}
        disabled={!ready}
        onClick={() => void open(link)}
        data-testid="session-moved-open"
      >
        {!busy && <ArrowRightLeft />}
        Open session
      </Button>
    </div>
  );
}

function HandedOffNote({ localId, member }: { localId: string; member: string }) {
  const members = useMembers(localId);
  return (
    <p data-testid="session-handed-off-note" className="py-2 text-center text-xs text-muted-foreground">
      {members ? memberName(members, member) : 'Someone in the project'} took this session over · This original is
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
  useWatchedChat(chatId);
  const move = useMove(chatId);
  const link = useMoveStatus(chatId);
  const sent = useChatOffer(chatId, chat?.projectId);
  const accepted = useAcceptedOffers((s) => (sent ? s.byOffer[sent.offer.id]?.prepared : undefined));
  const taken = sent?.offer.status === 'completed' ? sent.offer.recipientId : link && movedToMember(link);
  if (chat && taken) {
    const note = (
      <>
        <LeftMessages chatId={chat.id} />
        <HandedOffNote localId={chat.projectId} member={taken} />
      </>
    );
    return <ReadOnly note={note} />;
  }
  if (move && isUnderWay(move)) return <ReadOnly note={<MovingLine move={move} />} />;
  const held = move?.state.kind === 'held' ? move.state.problem : undefined;
  if (link && chat) return <ReadOnly note={<MovedNote key={link.moveId} link={link} chat={chat} held={held} />} />;
  const offer = sent && chat && (
    <OfferBanner key={sent.offer.id} sent={sent} chatId={chat.id} localId={chat.projectId} />
  );
  if (sent?.offer.status === 'accepted' && accepted?.state === 'ready') return <ReadOnly note={offer} />;
  return (
    <>
      {offer}
      {move && chat && <MoveFailedLine move={move} chat={chat} />}
      <DesktopThreadComposer {...props} />
    </>
  );
}
