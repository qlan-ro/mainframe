import { useRef } from 'react';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import type { DestinationClient } from './destinations';
import type { HandOffRequest } from './hand-off-request';
import { recoverMove, runMove, type MoveOutcome, type MovePlan } from './move-flow';
import { decideMoveRequest } from './move-requests';
import { openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
import { describeProblem, type Problem } from './review-rules';
import type { MoveSource } from './rows';
import { readMoveStatus, rememberMove, sourceMoves } from './status';
import type { MoveStep } from './use-move-dialog';

interface MoveRun {
  request: HandOffRequest;
  sourceId: string;
  client?: DestinationClient;
  read: () => MoveSource;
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
  open: (link: MoveLink) => Promise<void>,
) {
  const { chatId } = request;
  return async function recheck(link: MoveLink) {
    setError(undefined);
    try {
      if (!isActive(sourceId)) throw new Error('Return to the original worker to check this hand-off.');
      const { status, undone } = await checkMove(link, sourceId, chatId, client);
      if (!isActive(sourceId)) return;
      if (status) rememberMove(chatId, status);
      if (status?.moveId === link.moveId) {
        moveRecords.drop(link.moveId);
        return await open(status);
      }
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

/** Runs a reviewed move and opens it. */
export function useMoveRun(run: MoveRun) {
  const { request, sourceId, client, read, setStep, setError, onClose } = run;
  const { chatId, localId, suggestion } = request;
  const change = useDaemonSwitch();
  const cancelled = useRef(false);

  async function open(link: MoveLink) {
    if (!change) return;
    await openContinuation(link, localId, change).catch((e) => mfToast.error(describeProblem(e).title));
    onClose();
  }

  async function settle(outcome: MoveOutcome, plan: MovePlan) {
    if (!isActive(sourceId) || outcome.kind === 'cancelled') return onClose();
    if (outcome.kind !== 'unconfirmed') {
      rememberMove(chatId, outcome.link);
      if (suggestion) await decideMoveRequest(chatId, suggestion.requestId, 'accepted').catch(() => undefined);
    }
    if (outcome.kind !== 'moved') return setStep({ kind: 'done', outcome, plan });
    await open(outcome.link);
  }

  async function confirm(plan: MovePlan) {
    if (!client || !change) return;
    cancelled.current = false;
    setError(undefined);
    setStep({ kind: 'moving', plan, phase: 'check' });
    try {
      const outcome = await runMove({
        plan,
        source: sourceMoves(),
        destination: client.moves,
        recovery: moveRecords,
        current: () => read().rows,
        cancelled: () => cancelled.current,
        onPhase: (phase) => setStep({ kind: 'moving', plan, phase }),
      });
      await settle(outcome, plan);
    } catch (e) {
      const found = describeProblem(e);
      setError({ ...found, detail: found.detail || 'Nothing moved. Try again.' });
      setStep({ kind: 'choose' });
    }
  }

  const stop = () => {
    cancelled.current = true;
  };
  return { confirm, open, recheck: useRecheck(run, open), stop };
}
