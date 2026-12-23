import { useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { confirmWorkerBinding } from '../sessions/run-on/worker-bindings';
import { projectRemote } from './clone-project';
import type { DestinationClient } from './destinations';
import type { HandOffRequest } from './hand-off-request';
import { planMove, type MoveOutcome, type MovePhase, type MovePlan } from './move-flow';
import { describeProblem, type Problem } from './review-rules';
import type { MoveSource } from './rows';
import { sourceMoves } from './status';
import { useMoveRun } from './use-move-run';
import { useWorkerConnection } from './use-worker-connection';

export type MoveStep =
  | { kind: 'choose' }
  | { kind: 'review'; plan: MovePlan }
  | { kind: 'moving'; plan: MovePlan; phase: MovePhase | 'check' }
  | { kind: 'done'; outcome: Exclude<MoveOutcome, { kind: 'moved' | 'cancelled' }>; plan: MovePlan };

/** `clone` names the project to add on the worker first, in place of one it has. */
export type MoveChoice = { adapterId: string } & ({ projectId: string } | { clone: string });

async function destinationProject(client: DestinationClient, choice: MoveChoice, localId: string) {
  if ('projectId' in choice) return choice.projectId;
  const url = await projectRemote(localId);
  if (!url) throw new Error(`${choice.clone} has no Git remote to clone. Push it to one first.`);
  return (await client.clone({ url, name: choice.clone })).id;
}

export function useMoveDialog(request: HandOffRequest, readSession: () => MoveSource, onClose: () => void) {
  const { chatId, localId, suggestion } = request;
  const [step, setStep] = useState<MoveStep>({ kind: 'choose' });
  const [error, setError] = useState<Problem>();
  const { client, connect } = useWorkerConnection(setError);
  const [sourceId] = useState(() => getActiveDaemon().id);
  function read() {
    if (getActiveDaemon().id !== sourceId) throw new Error('Reopen the original chat to continue.');
    return readSession();
  }
  const { confirm, open, recheck, stop } = useMoveRun({ request, sourceId, client, read, setStep, setError, onClose });

  async function review(choice: MoveChoice) {
    if (!client) return;
    setError(undefined);
    try {
      const source = read();
      const projectId = await destinationProject(client, choice, localId);
      const { adapterId } = choice;
      const nextStep = suggestion?.nextStep ?? undefined;
      const target = { sourceId, chatId, workerId: client.linkId, title: source.title, projectId, adapterId, nextStep };
      const plan = await planMove(target, source.rows, sourceMoves(), client.moves);
      confirmWorkerBinding({ originWorkerId: sourceId, originProjectId: localId, workerId: client.id }, projectId);
      setStep({ kind: 'review', plan });
    } catch (e) {
      setError(describeProblem(e));
    }
  }

  function cancel() {
    if (step.kind !== 'moving') return onClose();
    if (step.phase !== 'commit' && step.phase !== 'activate') stop();
  }

  const back = () => setStep({ kind: 'choose' });
  return { step, error, client, connect, review, confirm, cancel, open, recheck, back };
}
