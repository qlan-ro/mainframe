/** One project's artifacts in a dialog, optionally opened on one of them. */
import { lazy, Suspense, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { LibraryHeader, useLibraryTitle } from './LibraryHeader';

const Library = lazy(async () => ({ default: (await import('./ArtifactLibrary')).ArtifactLibrary }));

export interface ArtifactLibraryDialogProps {
  projectId: string;
  /** The draft to open; the whole library when absent. */
  draftId?: string;
  initialVersion?: { artifactId: string; version?: number };
  /** The worker holding `draftId`; the connected one when absent. */
  worker?: string;
  close: () => void;
  onChanged?: () => void;
}

export function ArtifactLibraryDialog({
  projectId,
  draftId,
  initialVersion,
  worker,
  close,
  onChanged,
}: ArtifactLibraryDialogProps) {
  const dismiss = useRef<null | (() => void)>(null);
  const title = useLibraryTitle(projectId);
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
        className="flex h-[80vh] min-h-0 w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Suspense
          fallback={
            <>
              <LibraryHeader projectId={projectId} onClose={close} />
              <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
                <Spinner className="size-3.5" />
                Loading artifacts…
              </p>
            </>
          }
        >
          <Library
            projectId={projectId}
            initialDraftId={draftId}
            initialVersion={initialVersion}
            initialWorker={worker}
            onClose={close}
            onChanged={onChanged ?? (() => undefined)}
            dismiss={dismiss}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
