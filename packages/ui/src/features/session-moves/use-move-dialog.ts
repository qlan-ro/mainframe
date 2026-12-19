import { useEffect, useRef, useState } from 'react';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { isLiveShared } from '../branch-view/publish';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useChatController } from '../sessions/runtime/use-chat-controller';
import { connectDestination, type DestinationClient, type MoveDestination } from './destinations';
import { planMove, runMove, type MoveOutcome, type MovePhase, type MovePlan } from './move-flow';
import { openContinuation } from './open-continuation';
import { moveRecords } from './recovery';
import { moveSource } from './rows';
import { readMoveStatus, rememberMove, sourceMoves } from './status';

export type MoveStep =
  | { kind: 'choose' }
  | { kind: 'review'; plan: MovePlan }
  | { kind: 'moving'; plan: MovePlan; phase: MovePhase | 'check' }
  | { kind: 'done'; outcome: Exclude<MoveOutcome, { kind: 'moved' | 'cancelled' }>; plan: MovePlan };

export type MoveChoice = { projectId: string; adapterId: string };
const message = (e: unknown) => (e instanceof Error && e.message) || 'Something went wrong. Nothing moved.';

function useSourceSession(chatId: string) {
  const ctrl = useChatController(chatId, useDaemonPort());
  useEffect(() => {
    const release = ctrl.holdActive();
    const live = ctrl.subscribeLive();
    void ctrl.load().catch(() => undefined);
    return () => {
      live();
      release();
    };
  }, [ctrl]);
  return () => moveSource(ctrl.getState(), chatId, isLiveShared(chatId));
}

export function useMoveDialog(chatId: string, localId: string, onClose: () => void) {
  const readSession = useSourceSession(chatId);
  const change = useDaemonSwitch();
  const [step, setStep] = useState<MoveStep>({ kind: 'choose' });
  const [error, setError] = useState<string>();
  const [client, setClient] = useState<DestinationClient>();
  const cancelled = useRef(false);
  const sourceId = useRef(getActiveDaemon().id).current;
  useEffect(() => () => client?.close(), [client]);
  function read() {
    if (getActiveDaemon().id !== sourceId) throw new Error('Reopen the original session to continue.');
    return readSession();
  }

  async function connect(dest: MoveDestination) {
    setError(undefined);
    setClient(undefined);
    try {
      setClient(await connectDestination(dest));
    } catch (e) {
      setError(message(e));
    }
  }

  async function review(choice: MoveChoice) {
    if (!client) return;
    setError(undefined);
    try {
      const source = read();
      const target = { sourceId, chatId, workerId: client.id, title: source.title, ...choice };
      setStep({ kind: 'review', plan: await planMove(target, source.rows, sourceMoves(), client.moves) });
    } catch (e) {
      setError(message(e));
    }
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
      if (getActiveDaemon().id !== sourceId || outcome.kind === 'cancelled') return onClose();
      if (outcome.kind !== 'unconfirmed') rememberMove(chatId, outcome.link);
      if (outcome.kind !== 'moved') return setStep({ kind: 'done', outcome, plan });
      await open(outcome.link);
    } catch (e) {
      setError(message(e));
      setStep({ kind: 'choose' });
    }
  }

  async function open(link: MoveLink) {
    if (!change) return;
    try {
      await openContinuation(link, localId, change);
      onClose();
    } catch (e) {
      mfToast.error(message(e));
      onClose();
    }
  }

  /** After a lost commit reply: only the source's own status decides. */
  async function recheck(link: MoveLink) {
    setError(undefined);
    try {
      const status = await readMoveStatus(chatId);
      if (status?.moveId === link.moveId) {
        moveRecords.drop(link.moveId);
        return await open(status);
      }
      setError(status ? 'This session moved elsewhere.' : 'Not confirmed yet. Check again in a moment.');
    } catch (e) {
      setError(message(e));
    }
  }

  function cancel() {
    if (step.kind !== 'moving') return onClose();
    if (step.phase !== 'commit' && step.phase !== 'activate') cancelled.current = true;
  }

  return { step, error, client, connect, review, confirm, cancel, open, recheck };
}
