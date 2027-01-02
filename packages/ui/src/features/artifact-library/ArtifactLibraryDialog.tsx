/** One project's artifacts in a dialog, optionally opened on one of them. */
import { StateRow } from '@/features/shared/StateRow';
import { lazy, Suspense, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { LibraryHandle } from './ArtifactLibrary';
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
  const library = useRef<LibraryHandle>(null);
  const title = useLibraryTitle(projectId);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) (library.current?.dismiss ?? close)();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        resizeKey="project-artifacts"
        onEscapeKeyDown={(e) => {
          if (e.target instanceof Element && library.current?.closeFindBar(e.target)) e.preventDefault();
        }}
        className="flex h-[80vh] min-h-0 w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Suspense
          fallback={
            <>
              <LibraryHeader projectId={projectId} onClose={close} />
              <div className="p-4">
                <StateRow state="loading" message="Loading artifacts…" onRetry={null} />
              </div>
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
            handle={library}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
