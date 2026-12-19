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
import { isWorkspace } from '../project-workers/workspace-access';
import { useGranted } from '../project-workers/use-workspaces';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { knownLabel } from './worker-identity';
import { ReviewCheckout } from './ReviewCheckout';
import { connectDestination, linkDestination } from './destinations';
import { recoverMove } from './move-flow';
import { ChangedCheckout, openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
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

function useOpenContinuation(link: MoveLink, localId: string) {
  const change = useDaemonSwitch();
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState<ChangedCheckout>();
  async function open(reviewed?: string) {
    if (!change) return;
    setBusy(true);
    try {
      await openContinuation(link, localId, change, reviewed);
      setChanged(undefined);
    } catch (e) {
      if (e instanceof ChangedCheckout) {
        setChanged(e);
        return;
      }
      setChanged(undefined);
      mfToast.error(e instanceof Error ? e.message : 'Couldn’t open the continuation.');
    } finally {
      setBusy(false);
    }
  }
  return { change, busy, changed, setChanged, open };
}

function MovedNote({ link, localId }: { link: MoveLink; localId: string }) {
  const { change, busy, changed, setChanged, open } = useOpenContinuation(link, localId);
  return (
    <div
      data-testid="session-moved-note"
      className="flex items-center justify-center gap-3 py-2 text-xs text-muted-foreground"
    >
      {changed && <ReviewCheckout change={changed} close={() => setChanged(undefined)} confirm={open} busy={busy} />}
      <span>
        Continued on{' '}
        {isWorkspace(link.workerId) ? (
          <ProjectWorkerLabel localId={localId} workerId={link.workerId} />
        ) : (
          (knownLabel(link.workerId) ?? 'another worker')
        )}{' '}
        · this original is read-only
      </span>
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
      <MovedNote key={link.moveId} link={link} localId={chat.projectId} />
      <BottomStrip fixed />
    </div>
  );
}
