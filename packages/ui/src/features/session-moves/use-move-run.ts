import { useRef } from 'react';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { projectAccess } from '../cloud/workspace';
import { transferTo, type DestinationClient } from './destinations';
import type { HandOffRequest } from './hand-off-request';
import { makeWay } from './make-way';
import { recoverMove, runMove, type MoveOutcome, type MovePlan } from './move-flow';
import { acceptMoveRequest } from './move-requests';
import { openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
import { describeProblem, type Problem } from './review-rules';
import { readMoveStatus, rememberMove, requireWorker, sourceMoves } from './status';
import type { MoveStep } from './use-move-dialog';

interface MoveRun {
  request: HandOffRequest;
  sourceId: string;
  client?: DestinationClient;
  setStep: (step: MoveStep) => void;
  setError: (problem: Problem | undefined) => void;
  onClose: () => void;
}

const isActive = (workerId: string) => getActiveDaemon().id === workerId;

/** After a lost commit reply, only the source's own status decides. */
async function checkMove(link: MoveLink, sourceId: string, chatId: string, client?: DestinationClient) {
  const record = () => moveRecords.of(sourceId, chatId).find((r) => r.moveId === link.moveId);
  const pending = record();
  const status =
    pending && client?.linkId === link.workerId
      ? await recoverMove(pending, sourceMoves(), async () => client.moves, moveRecords)
      : await readMoveStatus(chatId);
  return { status, undone: !status && !record() };
}

/** Finds out what became of a move whose reply was lost. */
function useRecheck(
  { request, sourceId, client, setStep, setError }: MoveRun,
  keep: (link: MoveLink) => Promise<void>,
  open: (link: MoveLink) => Promise<void>,
) {
  const { chatId } = request;
  return async function recheck(link: MoveLink) {
    setError(undefined);
    try {
      if (!isActive(sourceId)) throw new Error('Return to the original worker to check this hand-off.');
      const { status, undone } = await checkMove(link, sourceId, chatId, client);
      if (!isActive(sourceId)) return;
      if (status?.moveId === link.moveId) {
        moveRecords.drop(link.moveId);
        await keep(status);
        return await open(status);
      }
      if (status) rememberMove(chatId, status);
      if (undone) setStep({ kind: 'choose' });
      const title = status ? 'This chat was handed off elsewhere.' : 'Not confirmed yet. Check again in a moment.';
      setError({
        title: undone ? 'The hand-off didn’t go through. You can continue here or try again.' : title,
        detail: '',
      });
    } catch (e) {
      setError(describeProblem(e));
    }
  };
}

/** Without access to the shared project the worker refuses to move a chat it still offers. */
async function endOffer({ chatId, localId }: HandOffRequest, shown?: string) {
  const access = projectAccess(localId);
  if (access) await makeWay(access.account, access.project, chatId, shown);
}

function nothingMoved(error: unknown): Problem {
  const { title, detail } = describeProblem(error);
  return { title, detail: detail || 'Nothing moved. Try again.' };
}

/** Keeps the committed move, and what it answers in the chat. */
async function keepMove({ chatId, suggestion }: HandOffRequest, link: MoveLink) {
  rememberMove(chatId, link);
  if (suggestion) await acceptMoveRequest(chatId, suggestion.requestId, link.moveId).catch(() => undefined);
}

/** Runs a reviewed move and opens it. */
export function useMoveRun(run: MoveRun) {
  const { request, sourceId, client, setStep, setError, onClose } = run;
  const { localId } = request;
  const change = useDaemonSwitch();
  const running = useRef(new AbortController());

  async function open(link: MoveLink) {
    if (!change) return;
    await openContinuation(link, { id: request.chatId, projectId: localId }, change).catch((e) =>
      mfToast.error(describeProblem(e).title),
    );
    onClose();
  }

  const keep = (link: MoveLink) => keepMove(request, link);

  async function settle(outcome: MoveOutcome, plan: MovePlan) {
    if (!isActive(sourceId) || outcome.kind === 'cancelled') return onClose();
    if (outcome.kind !== 'unconfirmed') await keep(outcome.link);
    if (outcome.kind !== 'moved') return setStep({ kind: 'done', outcome, plan });
    await open(outcome.link);
  }

  /** `withdraws` is the open offer the owner was told this ends. */
  async function confirm(plan: MovePlan, withdraws?: string) {
    if (!client || !change) return;
    const { signal } = (running.current = new AbortController());
    setError(undefined);
    setStep({ kind: 'moving', plan, phase: 'check' });
    try {
      requireWorker(sourceId);
      const outcome = await runMove({
        plan,
        source: sourceMoves(),
        destination: client.moves,
        transfer: transferTo(client, signal),
        recovery: moveRecords,
        cancelled: () => signal.aborted,
        makeWay: () => endOffer(request, withdraws),
        onPhase: (phase) => setStep({ kind: 'moving', plan, phase }),
      });
      await settle(outcome, plan);
    } catch (e) {
      setError(nothingMoved(e));
      setStep({ kind: 'choose' });
    }
  }

  return { confirm, open, recheck: useRecheck(run, keep, open), stop: () => running.current.abort() };
}
