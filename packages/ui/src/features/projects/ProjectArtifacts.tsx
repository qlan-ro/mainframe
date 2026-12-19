import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Lock, Server } from 'lucide-react';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { listArtifactDrafts } from '@/lib/api/artifacts';
import { ArtifactLibraryDialog } from '../artifact-library/ArtifactLibraryDialog';
import { useDraftVisibility } from '../artifact-library/availability';
import { useDraftLinks } from '../artifact-library/linked-workers';
import { useSharedWork } from '../cloud/workspace';
import { useRead } from '../published-artifacts/requests';
import { OverviewCard } from './OverviewCard';
import { workerLabel } from './placement/worker-client';

type Selection = { draftId?: string; worker?: string; initialVersion?: { artifactId: string } };
type Props = { projectId: string; open: (selection: Selection) => void };

function Publications({ projectId, open }: Props) {
  const work = useSharedWork(projectId);
  const transport = work?.account.transport;
  const id = work?.project?.id;
  const api = useMemo(() => (transport && id ? createCloudArtifactsApi(transport, id) : null), [transport, id]);
  const load = useCallback(() => api?.list() ?? Promise.resolve([]), [api]);
  const { value, error, retry } = useRead(load, !!api);
  if (!api) return null;
  if (error)
    return (
      <Button variant="link" onClick={retry}>
        Couldn’t load shared artifacts. Retry
      </Button>
    );
  return value
    ?.filter((row) => row.projectId === id && !row.archived)
    .slice(0, 3)
    .map((row) => (
      <Button
        key={row.id}
        variant="ghost"
        size="sm"
        className="min-w-0 justify-start px-1 font-normal"
        onClick={() => open({ initialVersion: { artifactId: row.id } })}
      >
        <FileText className="text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">{row.title}</span>
        <span className="text-meta text-muted-foreground">v{row.latestVersion}</span>
      </Button>
    ));
}

function PrivateDrafts({ projectId, open, running }: Props & { running: boolean }) {
  const visible = useDraftVisibility(projectId);
  const load = useCallback(() => listArtifactDrafts(projectId), [projectId]);
  const { value, error, retry } = useRead(load, true);
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) retry();
    wasRunning.current = running;
  }, [running, retry]);
  if (error)
    return (
      <Button variant="link" data-testid="draft-list-retry" onClick={retry}>
        Couldn’t load drafts. Retry
      </Button>
    );
  if (!value)
    return (
      <p role="status" className="p-1 text-sm text-muted-foreground">
        Loading drafts…
      </p>
    );
  const drafts = value.filter(visible);
  if (!drafts.length) return <p className="p-1 text-sm text-muted-foreground">No private drafts</p>;
  const single = drafts.length === 1 ? drafts[0] : undefined;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="min-w-0 justify-start px-1 font-normal"
      data-testid={single ? 'project-draft-' + single.id : 'project-private-drafts'}
      onClick={() => open({ draftId: single?.id })}
    >
      <Lock className="text-muted-foreground" aria-label="Private" />
      <span className="truncate">{single?.title ?? drafts.length + ' private drafts'}</span>
    </Button>
  );
}

export function ProjectArtifacts({ projectId, running = false }: { projectId: string; running?: boolean }) {
  const [selected, select] = useState<Selection>();
  const [revision, setRevision] = useState(0);
  const links = useDraftLinks(projectId);
  const all = (
    <Button variant="link" size="xs" data-testid="project-library" onClick={() => select({})}>
      All artifacts
    </Button>
  );
  return (
    <OverviewCard title="Artifacts" action={all}>
      <Publications key={'published-' + revision} projectId={projectId} open={select} />
      <PrivateDrafts running={running} key={'private-' + revision} projectId={projectId} open={select} />
      {links.map(({ workerId }) => (
        <Button
          key={workerId}
          variant="ghost"
          size="sm"
          data-testid={'project-worker-drafts-' + workerId}
          className="min-w-0 justify-start px-1 font-normal"
          onClick={() => select({ worker: workerId })}
        >
          <Server className="text-muted-foreground" aria-hidden />
          <span className="truncate">Private drafts on {workerLabel(workerId)}</span>
        </Button>
      ))}
      {selected && (
        <ArtifactLibraryDialog
          projectId={projectId}
          {...selected}
          close={() => select(undefined)}
          onChanged={() => setRevision((n) => n + 1)}
        />
      )}
    </OverviewCard>
  );
}
