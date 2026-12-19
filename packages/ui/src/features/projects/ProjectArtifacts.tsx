import { useSharedWork } from '../cloud/workspace';
import { available } from '../artifact-library/availability';
import { useEffect, useState } from 'react';
import { Lock, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type ArtifactDraftSummary, listArtifactDrafts } from '@/lib/api/artifacts';
import { ArtifactLibraryDialog } from '../artifact-library/ArtifactLibraryDialog';
import { OverviewCard } from './OverviewCard';
import { useDraftLinks } from '../artifact-library/linked-workers';
import { workerLabel } from './placement/worker-client';

export function ProjectArtifacts({ projectId }: { projectId: string }) {
  const [selected, select] = useState<string>();
  const [worker, setWorker] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [rows, setDrafts] = useState<ArtifactDraftSummary[] | null>();
  const work = useSharedWork(projectId);
  const drafts = rows?.filter((d) => available(d, work)) ?? rows;
  function refresh() {
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    let active = true;
    void listArtifactDrafts(projectId).then(
      (list) => {
        if (active) setDrafts(list);
      },
      () => {
        if (active) setDrafts(null);
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, revision]);
  const all = (
    <Button variant="link" size="xs" data-testid="project-library" onClick={() => select('')}>
      All artifacts
    </Button>
  );
  return (
    <OverviewCard title="Artifacts" action={all}>
      {drafts === undefined && (
        <p role="status" className="p-1 text-sm text-muted-foreground">
          Loading drafts…
        </p>
      )}
      {drafts === null && (
        <Button variant="link" data-testid="draft-list-retry" onClick={refresh}>
          Couldn’t load drafts. Retry
        </Button>
      )}
      {drafts?.length === 0 && <p className="p-1 text-sm text-muted-foreground">No private drafts</p>}
      {drafts?.slice(0, 3).map((draft) => (
        <Button
          variant="ghost"
          size="sm"
          key={draft.id}
          data-testid={`project-draft-${draft.id}`}
          className="min-w-0 justify-start px-1 font-normal"
          onClick={() => select(draft.id)}
        >
          <Lock className="text-muted-foreground" aria-label="Private" />
          <span className="truncate">{draft.title}</span>
        </Button>
      ))}
      <LinkedWorkerDrafts
        projectId={projectId}
        open={(workerId) => {
          setWorker(workerId);
          select('');
        }}
      />
      {selected !== undefined && (
        <ArtifactLibraryDialog
          projectId={projectId}
          draftId={selected || undefined}
          worker={worker}
          close={() => {
            select(undefined);
            setWorker(undefined);
          }}
          onChanged={refresh}
        />
      )}
    </OverviewCard>
  );
}

/** Entries for personal workers linked to this project through Run on. */
function LinkedWorkerDrafts({ projectId, open }: { projectId: string; open: (workerId: string) => void }) {
  return useDraftLinks(projectId).map(({ workerId }) => (
    <Button
      variant="ghost"
      size="sm"
      key={workerId}
      data-testid={`project-worker-drafts-${workerId}`}
      className="min-w-0 justify-start px-1 font-normal"
      onClick={() => open(workerId)}
    >
      <Server className="text-muted-foreground" aria-hidden />
      <span className="truncate">Private drafts on {workerLabel(workerId)}</span>
    </Button>
  ));
}
