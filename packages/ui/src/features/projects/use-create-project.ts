import { mfToast } from '@/lib/toast';
import { endOpening, takeTurn } from '../sessions/navigation-turn';
import { useRef, useState } from 'react';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { openOnWorker } from './placement/open-placed';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { createNamedProject } from '@/lib/api/projects';
import { useCreationWorker } from './use-creation-worker';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { reloadProjects } from '@/store/projects';
import { useOpenBot } from './bot-directory';
import { preferredWorker, setCoordinatorWorker, usePlacement, type Origin } from './placement/placement-store';
import { explainMissing, workerApi } from './placement/worker-client';
/** The coordinator starts where the person made the project. A shared project worker never holds a private one. */
function startCoordinatorHere(place: Origin) {
  if (isWorkspace(place.workerId) || preferredWorker(usePlacement.getState(), place) === place.workerId) return;
  setCoordinatorWorker(place, place.workerId);
}

function useCreateRequest(workerId: string, daemon: string, port: number) {
  const pending = useRef<{ key: string; id: string }>(undefined);
  return async (name: string, folders: string[]) => {
    const key = JSON.stringify([workerId, name, folders]);
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
    const { id } = pending.current;
    if (workerId !== daemon) return (await workerApi(workerId)).createProject(name, folders, id);
    return createNamedProject(port, name, folders, id).catch((e: unknown) =>
      explainMissing(getActiveDaemon().label, e),
    );
  };
}

export function useCreateProject(close: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const daemon = useCreationWorker(close);
  const [workerId, select] = useState(daemon);
  const switchToWorker = useSwitchToWorker();
  const port = useDaemonPort();
  const openHome = useOpenBot();
  const submit = useCreateRequest(workerId, daemon, port);
  async function create(name: string, folders: string[]) {
    if (!name || busy) return;
    setBusy(true);
    try {
      const project = await submit(name, folders);
      await done(project.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create project.');
      setBusy(false);
    }
  }
  async function done(id: string) {
    startCoordinatorHere({ workerId, projectId: id });
    if (daemon !== getActiveDaemon().id) return;
    close();
    const current = takeTurn();
    try {
      if (workerId !== daemon) {
        await openOnWorker({ workerId, projectId: id }, switchToWorker, current);
      } else {
        await reloadProjects(port);
        if (current() && daemon === getActiveDaemon().id) await openHome(id);
      }
    } catch (e) {
      if (!current()) return;
      endOpening();
      mfToast.error('Project created, but couldn’t open it.', {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  }
  function chooseWorker(id: string) {
    setError('');
    select(id);
  }
  return { create, busy, setBusy, error, done, workerId, chooseWorker };
}
