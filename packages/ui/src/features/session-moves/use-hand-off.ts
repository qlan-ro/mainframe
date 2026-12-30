/** The Hand off dialog: what is chosen, what goes along with that choice, and the one press that sends it. */
import { useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { linkCopy, linkedCopy } from '../cloud/linked-copy';
import { projectAccess } from '../cloud/workspace';
import { projectRemote, useClone } from './clone-project';
import { Stopped, useLifetime } from './follow';
import { leftBehind, type LeftBehind } from '../sessions/new-thread/unsent-in-chat';
import type { HandOffRequest } from './hand-off-request';
import { land, type Landing } from './landing';
import { planMove, type MovePlan } from './move-flow';
import { startMove } from './move-runner';
import { describeProblem, type Problem } from './review-rules';
import { requireWorker, sourceMoves } from './status';
import type { DestinationClient, MoveDestination } from './destinations';
import { useChecked } from './use-checked';
import { useChoice } from './use-choice';
import { usePersonHandOff, type PersonPlan } from './use-person-hand-off';
import { useWorkerConnection } from './use-worker-connection';
import { workerLink } from './worker-identity';

type Planned =
  { kind: 'worker'; plan: MovePlan; to: MoveDestination; left: LeftBehind } | { kind: 'member'; plan: PersonPlan };

async function remoteUrl(chatId: string, name: string) {
  const { remote, reason } = await projectRemote({ chatId });
  if (!remote) throw new Error(reason ?? `${name} has no Git remote to clone. Push it to one first.`);
  return remote.url;
}

/** Clones the project where it is missing, which has to end before there is anything to check. */
function useCloneThere(
  { chatId, localId }: HandOffRequest,
  landed: (projectId: string) => Promise<void>,
  setError: (problem: Problem | undefined) => void,
) {
  // Ends before the connection closes, so a running clone can still be cancelled.
  const life = useLifetime();
  const { clone, progress } = useClone();
  const [cloning, setCloning] = useState(false);
  async function start(landing: Landing, client: DestinationClient, sourceId: string) {
    const here = { workerId: sourceId, projectId: localId };
    setCloning(true);
    setError(undefined);
    try {
      const projectId = await land(landing, client, {
        clone,
        url: () => remoteUrl(chatId, 'clone' in landing ? landing.clone : ''),
        signal: life.signal(),
        linked: linkedCopy(client.id, here),
        link: (id) => linkCopy(client.id, here, id),
      });
      await landed(projectId);
    } catch (e) {
      if (!(e instanceof Stopped)) setError(describeProblem(e));
    } finally {
      setCloning(false);
    }
  }
  return { start, cloning, progress };
}

interface Checked {
  request: HandOffRequest;
  sourceId: string;
  client?: DestinationClient;
  choice: ReturnType<typeof useChoice>;
  leftOut: string[];
  read: ReturnType<typeof usePersonHandOff>['read'];
}

/** Reads what goes along for exactly what is chosen, again after every change. */
function usePlan({ request, sourceId, client, choice: { target, choice }, leftOut, read }: Checked) {
  const { chatId, suggestion } = request;
  const landing = choice && 'projectId' in choice ? choice : undefined;
  const place = target?.kind === 'member' ? [target.member.membershipId] : landing && [client?.id, landing];
  const scope = JSON.stringify(place) ?? '';
  return useChecked<Planned>(place && JSON.stringify([scope, leftOut]), scope, async () => {
    requireWorker(sourceId);
    if (target?.kind === 'member') return { kind: 'member', plan: await read(target.member, leftOut) };
    if (target?.kind !== 'worker' || !client || !landing) throw new Error('Choose where the session goes.');
    const { projectId, adapterId } = landing;
    const source = await workerLink(sourceMoves(), getActiveDaemon().label);
    requireWorker(sourceId);
    const nextStep = suggestion?.nextStep ?? undefined;
    const to = { sourceId, source, chatId, workerId: client.linkId, projectId, adapterId, nextStep, leftOut };
    const plan = await planMove(to, sourceMoves(), client.moves);
    return { kind: 'worker', plan, to: target.worker, left: leftBehind(chatId) };
  });
}

/** `withdraws` is the open offer the dialog says this ends. */
export function useHandOff(request: HandOffRequest, withdraws: string | undefined, close: () => void) {
  const { localId } = request;
  const [sourceId] = useState(() => getActiveDaemon().id);
  const [leftOut, setLeftOut] = useState<string[]>(request.again?.leftOut ?? []);
  const [cloneError, setCloneError] = useState<Problem>();
  const connection = useWorkerConnection(() => setCloneError(undefined));
  const { client } = connection;
  const choice = useChoice(request, connection);
  const person = usePersonHandOff(request, close);
  const there = useCloneThere(request, choice.landed, setCloneError);
  const plan = usePlan({ request, sourceId, client, choice, leftOut, read: person.read });
  const landing = choice.choice;

  function send() {
    const planned = plan.value;
    if (planned?.kind === 'member') return void person.send(planned.plan, withdraws);
    if (planned?.kind !== 'worker') return;
    const { suggestion } = request;
    const shared = projectAccess(localId);
    startMove({ plan: planned.plan, to: planned.to, localId, shared, withdraws, suggestion });
    close();
  }

  return {
    choice,
    plan,
    there,
    leftOut,
    keepHere: (paths: string[]) => setLeftOut([...new Set([...leftOut, ...paths])]),
    letGo: (path: string) => setLeftOut(leftOut.filter((kept) => kept !== path)),
    reconnect: () => void connection.connect(choice.target?.kind === 'worker' ? choice.target.worker : undefined),
    clone: landing && 'clone' in landing && client ? () => void there.start(landing, client, sourceId) : undefined,
    cloneFailed: !!cloneError,
    sending: person.busy,
    sendFailed: !!person.error,
    problem: cloneError ?? person.error ?? plan.problem,
    send,
  };
}
