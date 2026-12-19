/**
 * The ordinary transcript composer, or, for a session whose source worker
 * confirms a committed move, a read-only marker that opens the continuation.
 */
import { useEffect, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { BottomStrip } from '../chat/composer/strips/BottomStrip';
import { useChatExtras } from '../chat/runtime/chat-extras';
import { DesktopThreadComposer } from '../chat/thread/DesktopThreadComposer';
import type { ChatThreadVariant } from '../chat/thread/TranscriptThread';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { workerLabel } from '../projects/placement/worker-client';
import { connectDestination, linkDestination } from './destinations';
import { recoverMove } from './move-flow';
import { openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
import { pendingMoves, rememberMove, sourceMoves, useMoveStatus } from './status';

function useRecovery(chatId: string | undefined, localId: string | undefined) {
  useEffect(() => {
    if (!chatId || !localId) return;
    for (const record of pendingMoves(chatId)) {
      const destination = async () => {
        const dest = await linkDestination(record.workerId, localId, workerLabel(record.workerId));
        const client = await connectDestination(dest);
        return {
          discard: (...args: Parameters<typeof client.moves.discard>) =>
            client.moves.discard(...args).finally(client.close),
        };
      };
      void recoverMove(record, sourceMoves(), destination, moveRecords).then(
        (link) => link && rememberMove(chatId, link),
        () => undefined,
      );
    }
  }, [chatId, localId]);
}

function MovedNote({ link, localId }: { link: MoveLink; localId: string }) {
  const change = useDaemonSwitch();
  const [busy, setBusy] = useState(false);
  async function open() {
    if (!change) return;
    setBusy(true);
    try {
      await openContinuation(link, localId, change);
    } catch (e) {
      mfToast.error(e instanceof Error ? e.message : 'Couldn’t open the continuation.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      data-testid="session-moved-note"
      className="flex items-center justify-center gap-3 py-2 text-xs text-muted-foreground"
    >
      <span>Continued on {workerLabel(link.workerId)} · this original is read-only</span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy || !change}
        onClick={() => void open()}
        data-testid="session-moved-open"
      >
        <ArrowRightLeft />
        Open continuation
      </Button>
    </div>
  );
}

export function MoveAwareComposer(props: { variant: ChatThreadVariant; readOnly: boolean }) {
  const chat = useChatExtras()?.state.chatConfig;
  const chatId = props.variant === 'main' && !props.readOnly ? chat?.id : undefined;
  useRecovery(chatId, chat?.projectId);
  const link = useMoveStatus(chatId);
  if (!link || !chat) return <DesktopThreadComposer {...props} />;
  return (
    <div className="flex min-h-0 flex-col">
      <MovedNote link={link} localId={chat.projectId} />
      <BottomStrip fixed />
    </div>
  );
}
