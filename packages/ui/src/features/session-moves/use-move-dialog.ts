import { useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { linkCopy, linkedCopy } from '../cloud/linked-copy';
import { confirmWorkerBinding } from '../sessions/run-on/worker-bindings';
import { projectRemote, useClone } from './clone-project';
import { useLifetime } from './follow';
import type { HandOffRequest } from './hand-off-request';
import { land, type Landing } from './landing';
import { planMove, type MoveOutcome, type MovePhase, type MovePlan } from './move-flow';
import { describeProblem, type Problem } from './review-rules';
import { requireWorker, sourceMoves } from './status';
import { useMoveRun } from './use-move-run';
import { useWorkerConnection } from './use-worker-connection';
import { workerLink } from './worker-identity';

export type MoveStep =
  | { kind: 'choose' }
  | { kind: 'review'; plan: MovePlan }
  | { kind: 'moving'; plan: MovePlan; phase: MovePhase | 'check' }
  | { kind: 'done'; outcome: Exclude<MoveOutcome, { kind: 'moved' | 'cancelled' }>; plan: MovePlan };

export type MoveChoice = { adapterId: string } & Landing;

async function remoteUrl(chatId: string, name: string) {
  const { remote, reason } = await projectRemote({ chatId });
  if (!remote) throw new Error(reason ?? `${name} has no Git remote to clone. Push it to one first.`);
  return remote.url;
}

export function useMoveDialog(request: HandOffRequest, onClose: () => void) {
  const { chatId, localId, suggestion } = request;
  const [step, setStep] = useState<MoveStep>({ kind: 'choose' });
  const [error, setError] = useState<Problem>();
  // Ends before the connection below closes, so a running clone can still be cancelled.
  const life = useLifetime();
  const { clone, progress } = useClone();
  const { client, connect, failed } = useWorkerConnection(() => setError(undefined));
  const [sourceId] = useState(() => getActiveDaemon().id);
  const { confirm, open, recheck, stop } = useMoveRun({ request, sourceId, client, setStep, setError, onClose });

  async function review(choice: MoveChoice) {
    if (!client) return;
    setError(undefined);
    try {
      requireWorker(sourceId);
      const { adapterId } = choice;
      const here = { workerId: sourceId, projectId: localId };
      const projectId = await land(choice, client, {
        clone,
        url: () => remoteUrl(chatId, 'clone' in choice ? choice.clone : ''),
        signal: life.signal(),
        linked: linkedCopy(client.id, here),
        link: (id) => linkCopy(client.id, here, id),
      });
      const nextStep = suggestion?.nextStep ?? undefined;
      const source = await workerLink(sourceMoves(), getActiveDaemon().label);
      requireWorker(sourceId);
      const target = { sourceId, source, chatId, workerId: client.linkId, projectId, adapterId, nextStep };
      const plan = await planMove(target, sourceMoves(), client.moves);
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
  return { step, error, client, failed, cloning: progress, connect, review, confirm, cancel, open, recheck, back };
}
