/** One project's artifacts in a dialog, optionally opened on one of them. */
import { lazy, Suspense, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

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
        <DialogTitle className="sr-only">Artifacts</DialogTitle>
        <Suspense
          fallback={
            <div role="status" className="p-4">
              Opening artifacts…
            </div>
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
