/** A private draft over the whole transcript, to read only: the phone has no library to edit it in. */
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CenteredState } from '@/features/shared/CenteredState';
import { getArtifactDraft, type ArtifactDraft } from '@/lib/api/artifacts';
import { FadeLabel } from '@/components/ui/fade-label';
import { decodeDraftFile } from './draft-files';
import { DraftPreview } from './DraftPreview';

interface DraftReaderProps {
  projectId: string;
  draftId: string;
  title: string;
  close: () => void;
}

function Page({ draft }: { draft: ArtifactDraft }) {
  const file = draft.files.find(({ path }) => path === draft.entrypoint) ?? draft.files[0];
  const decoded = useMemo(() => file && decodeDraftFile(file.path, file.contentBase64), [file]);
  if (!file || !decoded) return <CenteredState state="empty" message="This draft has no files" />;
  const still = decoded.previewKind === 'html' && /<script\b/i.test(decoded.text ?? '');
  return (
    <>
      {still && (
        <p data-testid="draft-reader-still" className="border-b px-4 py-2 text-xs text-muted-foreground">
          This page’s scripts don’t run here. Run it in Mainframe on your computer.
        </p>
      )}
      <DraftPreview bundle={draft} file={file} decoded={decoded} />
    </>
  );
}

const RETRY_ID = 'draft-reader-retry';

export function DraftReader({ projectId, draftId, title, close }: DraftReaderProps) {
  const [draft, setDraft] = useState<ArtifactDraft | null>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setDraft(undefined);
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    let current = true;
    getArtifactDraft(projectId, draftId).then(
      (found) => current && setDraft(found),
      () => current && setDraft(null),
    );
    return () => {
      current = false;
    };
  }, [projectId, draftId, attempt]);
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        data-testid="draft-reader"
        closeButtonClassName="top-0.5 right-0.5 size-11"
        className="top-0 left-0 flex h-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 ring-0 sm:max-w-none"
      >
        <DialogTitle className="flex h-12 shrink-0 items-center border-b pr-14 pl-4 text-sm">
          <FadeLabel>{draft?.title ?? title}</FadeLabel>
        </DialogTitle>
        <DialogDescription className="sr-only">Private draft</DialogDescription>
        <div className="flex min-h-0 flex-1 flex-col">
          {draft === undefined ? (
            <CenteredState state="loading" message="Loading the draft…" onRetry={retry} testId={RETRY_ID} />
          ) : draft ? (
            <Page draft={draft} />
          ) : (
            <CenteredState
              state="failed"
              message="Couldn’t load the draft"
              reason="The worker didn’t send it"
              onRetry={retry}
              testId={RETRY_ID}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
