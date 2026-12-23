import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Lock } from 'lucide-react';
import { createCloudArtifactsApi } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ArtifactLibraryDialog } from '../artifact-library/ArtifactLibraryDialog';
import { useDrafts } from '../artifact-library/use-drafts';
import { useSharedWork } from '../cloud/workspace';
import { useRead } from '../published-artifacts/requests';
import { OverviewCard } from './OverviewCard';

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
  const { drafts, loading, error, reload } = useDrafts(projectId);
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) reload();
    wasRunning.current = running;
  }, [running, reload]);
  return (
    <>
      {error && (
        <Button variant="link" data-testid="draft-list-retry" onClick={reload}>
          Couldn’t load drafts. Retry
        </Button>
      )}
      {loading && !drafts.length && (
        <p role="status" className="p-1 text-sm text-muted-foreground">
          Loading drafts…
        </p>
      )}
      {!loading && !error && !drafts.length && <p className="p-1 text-sm text-muted-foreground">No private drafts</p>}
      {drafts.slice(0, 3).map(({ draft, source, offline }) => (
        <Button
          key={source.workerId + draft.id}
          variant="ghost"
          size="sm"
          className={cn('min-w-0 justify-start px-1 font-normal', offline && 'text-muted-foreground')}
          data-testid={'project-draft-' + draft.id}
          onClick={() => open({ draftId: draft.id, worker: source.workerId })}
        >
          <Lock className="text-muted-foreground" aria-label="Private" />
          <span className="truncate">{draft.title}</span>
        </Button>
      ))}
    </>
  );
}

export function ProjectArtifacts({ projectId, running = false }: { projectId: string; running?: boolean }) {
  const [selected, select] = useState<Selection>();
  const [revision, setRevision] = useState(0);
  const all = (
    <Button variant="link" size="xs" data-testid="project-library" onClick={() => select({})}>
      All artifacts
    </Button>
  );
  return (
    <OverviewCard title="Artifacts" action={all}>
      <Publications key={'published-' + revision} projectId={projectId} open={select} />
      <PrivateDrafts running={running} key={'private-' + revision} projectId={projectId} open={select} />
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
