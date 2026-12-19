import { useEffect, useMemo, useRef, useState } from 'react';
import { createCloudApi, type CloudProject, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import { RegisterWorker } from './RegisterWorker';
import { WorkerList } from './WorkerList';
import { loadWorkers, type WorkerView } from './worker-state';

export interface ProjectWorkersProps {
  project: CloudProject;
  transport: CloudTransport;
  onAdd?: () => void;
}

function useWorkers({ project, transport }: ProjectWorkersProps) {
  const { id, membershipId, role } = project;
  const [generation, setGeneration] = useState(0);
  const query = useMemo(
    () => ({ id, membershipId, role, transport, generation }),
    [id, membershipId, role, transport, generation],
  );
  const api = useMemo(() => createCloudWorkersApi(transport, id), [transport, id]);
  const [result, setResult] = useState<{ query: typeof query; view: WorkerView }>();
  const view = result?.query === query ? result.view : undefined;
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
      setResult((prev) => (prev?.query === query && prev.view === view ? { query, view: next } : prev)),
  };
}

export function ProjectWorkers(props: ProjectWorkersProps) {
  const { project, onAdd } = props;
  const { api, view, refresh, update } = useWorkers(props);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const [adding, add] = useState(false);
  const owner = project.role === 'owner';
  return (
    <section className="grid gap-3 pt-2" aria-label="Project workers" data-testid="project-workers-section">
      <WorkerHeader
        refreshButton={refreshButton}
        loading={!view}
        retry={view?.kind === 'error' && !view.changed}
        refresh={() => view && refresh()}
        onAdd={owner && view?.kind === 'ready' ? (onAdd ?? (() => add(true))) : undefined}
      />
      {owner && adding && view?.kind === 'ready' && (
        <RegisterWorker
          key={project.membershipId}
          api={api}
          onClose={() => add(false)}
          onRegistered={() => {
            add(false);
            refresh();
          }}
        />
      )}
      {!view && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading project workers…
        </p>
      )}
      {view?.kind === 'error' && (
        <p role="alert" className="text-sm text-fail">
          {view.message}
        </p>
      )}
      {view?.kind === 'ready' && (
        <WorkerList
          api={api}
          view={view}
          owner={owner}
          membershipId={project.membershipId}
          onUpdate={update}
          focusRefresh={() => refreshButton.current?.focus()}
        />
      )}
    </section>
  );
}

interface WorkerHeaderProps {
  refreshButton: React.Ref<HTMLButtonElement>;
  loading: boolean;
  retry: boolean;
  refresh: () => void;
  onAdd?: () => void;
}
function WorkerHeader({ refreshButton, loading, retry, refresh, onAdd }: WorkerHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">Project workers</h3>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={refreshButton}
          type="button"
          size="sm"
          variant="outline"
          aria-disabled={loading}
          onClick={refresh}
          data-testid="project-workers-refresh"
        >
          {retry ? 'Retry' : 'Refresh'}
        </Button>
        {onAdd && (
          <Button type="button" size="sm" onClick={onAdd} data-testid="project-workers-add">
            Add project worker
          </Button>
        )}
      </div>
    </div>
  );
}
