import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { type ArtifactDraftSummary, listArtifactDrafts } from '@/lib/api/artifacts';
import { OverviewCard } from './OverviewCard';

const Library = lazy(async () => ({ default: (await import('../artifact-library/ArtifactLibrary')).ArtifactLibrary }));

function LibraryDialog({
  projectId,
  selected,
  close,
  refresh,
}: {
  projectId: string;
  selected: string;
  close: () => void;
  refresh: () => void;
}) {
  const dismiss = useRef<null | (() => void)>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) (dismiss.current ?? close)();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        resizeKey="project-artifacts"
        className="flex h-[80vh] min-h-0 flex-col overflow-hidden p-0 sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">Private artifact library</DialogTitle>
        <Suspense
          fallback={
            <div role="status" className="p-4">
              Opening artifacts…
            </div>
          }
        >
          <Library
            projectId={projectId}
            initialDraftId={selected || undefined}
            onClose={close}
            onChanged={refresh}
            dismiss={dismiss}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectArtifacts({ projectId }: { projectId: string }) {
  const [selected, select] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<ArtifactDraftSummary[] | null>();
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
      {selected !== undefined && (
        <LibraryDialog projectId={projectId} selected={selected} close={() => select(undefined)} refresh={refresh} />
      )}
    </OverviewCard>
  );
}
