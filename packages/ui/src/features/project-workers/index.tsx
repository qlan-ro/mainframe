import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useMemo, useState } from 'react';
import { PlusIcon } from 'lucide-react';
import { createCloudApi, type CloudProject, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import { useKnownCloud } from '../cloud/known';
import { TabAction } from '../projects/settings/tab-action';
import { useRegisteredCount } from '../worker-setup/run-setup';
import { useUnfinishedSetups } from '../worker-setup/setups';
import { openWorkerSetup } from '../worker-setup/view';
import { WorkerList } from './WorkerList';
import { loadWorkers, type WorkerView } from './worker-state';

export interface ProjectWorkersProps {
  project: CloudProject;
  transport: CloudTransport;
}

function useWorkers({ project, transport }: ProjectWorkersProps) {
  const { id, membershipId, role } = project;
  const [generation, setGeneration] = useState(0);
  const registered = useRegisteredCount();
  const query = useMemo(
    () => ({ id, membershipId, role, transport, generation, registered }),
    [id, membershipId, role, transport, generation, registered],
  );
  const api = useMemo(() => createCloudWorkersApi(transport, id), [transport, id]);
  const [result, setResult] = useState<{ query: typeof query; view: WorkerView }>();
  const same = result?.query.id === id && result.query.membershipId === membershipId && result.query.role === role;
  // The list stays while it is read again, and with it the button a closing wizard gives focus back to.
  const view = result?.query === query || (same && result?.view.kind === 'ready') ? result?.view : undefined;
  useEffect(() => {
    let active = true;
    const source = { api, members: () => createCloudApi(query.transport).members(query.id) };
    void loadWorkers(source, query.role === 'owner').then((view) => {
      if (active) setResult({ query, view });
    });
    return () => {
      active = false;
    };
  }, [api, query]);

  return {
    api,
    view,
    refresh: () => setGeneration((prev) => prev + 1),
    update: (next: WorkerView) =>
      setResult((prev) => (prev && prev.view === view ? { query: prev.query, view: next } : prev)),
  };
}

function AddWorker({ projectId }: { projectId: string }) {
  return (
    <TabAction>
      <Button size="sm" onClick={() => openWorkerSetup({ projectId })} data-testid="project-workers-add">
        <PlusIcon />
        Add project worker…
      </Button>
    </TabAction>
  );
}

const WHAT = 'A project worker is a server that sessions and shared bots in this project can run on.';

/** Members can ask only a person they know of, so the owner is named once the member list was open here. */
function useOwnerName({ membershipId }: CloudProject) {
  const people = useKnownCloud((s) => s.known?.members[membershipId]?.list);
  return people?.find((member) => member.role === 'owner')?.name ?? 'the project’s owner';
}

function Intro({ project, empty }: { project: CloudProject; empty: boolean }) {
  const owner = project.role === 'owner';
  const name = useOwnerName(project);
  if (!empty)
    return (
      <p className="text-xs text-muted-foreground">
        {WHAT} {owner ? 'Everyone you allow gets' : 'You get'} a private workspace there.
      </p>
    );
  return (
    <p className="text-sm text-muted-foreground" data-testid="project-workers-empty">
      {owner
        ? 'No project workers yet. Add a server that people in this project can run sessions on.'
        : `There is no project worker you can use. ${WHAT} Ask ${name} to add one or give you access.`}
    </p>
  );
}

export function ProjectWorkers(props: ProjectWorkersProps) {
  const { project } = props;
  const { api, view, refresh, update } = useWorkers(props);
  const owner = project.role === 'owner';
  const unfinished = useUnfinishedSetups();
  const setups = owner ? unfinished.filter((setup) => setup.project?.id === project.id) : [];
  return (
    <section className="grid grid-cols-1 gap-5" aria-label="Project workers" data-testid="project-workers-section">
      {!view && (
        <StateRow state="loading" message="Loading workers…" onRetry={refresh} testId="project-workers-loading-retry" />
      )}
      {view?.kind === 'error' && (
        <StateRow
          state="failed"
          message="Couldn’t load the workers"
          reason={view.message}
          onRetry={refresh}
          testId="project-workers-refresh"
        />
      )}
      {view?.kind === 'ready' && (
        <>
          {owner && <AddWorker projectId={project.id} />}
          <Intro project={project} empty={!view.workers.length && !setups.length} />
          {(view.workers.length > 0 || setups.length > 0) && (
            <WorkerList
              api={api}
              view={view}
              owner={owner}
              membershipId={project.membershipId}
              setups={setups}
              onUpdate={update}
            />
          )}
        </>
      )}
    </section>
  );
}
