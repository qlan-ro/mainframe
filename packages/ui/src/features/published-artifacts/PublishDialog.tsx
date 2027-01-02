import { useState } from 'react';
import type { CloudPublication } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BundleFiles, BundlePreview } from './BundlePreview';
import { BundleCompare } from './BundleCompare';
import { ActionError, Choice, folderOptions, ReadState } from './Fields';
import { useUnsavedForm } from '../shared/use-unsaved-form';
import { usePublication, type PublishInput } from './use-publication';

type Props = PublishInput & { onClose: () => void };

type PublicationReview = ReturnType<typeof usePublication>;

function InspectBundle({ bundle }: { bundle: CloudPublication['bundle'] }) {
  const [inspect, setInspect] = useState(false);
  return (
    <>
      <h3 className="break-words text-title font-semibold">{bundle.title}</h3>
      <BundleFiles bundle={bundle} />
      <Button
        size="sm"
        variant="outline"
        aria-expanded={inspect}
        data-testid="published-inspect-bundle"
        onClick={() => setInspect(!inspect)}
      >
        {inspect ? 'Hide preview' : 'Preview files'}
      </Button>
      {inspect && <BundlePreview bundle={bundle} />}
    </>
  );
}

function DestinationField({ publication, existing }: { publication: PublicationReview; existing: boolean }) {
  const { destination, folder, folders, latest, pending, setFolder } = publication;
  if (!destination.value) return <ReadState {...destination} />;
  return existing ? (
    <p>Folder · {folders?.find(({ id }) => id === latest?.artifact.folderId)?.name ?? 'No folder'}</p>
  ) : (
    <label className="flex flex-wrap items-center gap-2">
      Folder
      <Choice
        label="Folder"
        testId="published-destination"
        options={folderOptions(folders ?? [])}
        value={folder}
        disabled={Boolean(pending)}
        onChange={setFolder}
      />
    </label>
  );
}

function ReviewBody({ publication, base }: { publication: PublicationReview; base: Props['base'] }) {
  const { action, archived, bundle, conflict, landed, note, pending, published, setNote, unconfirmed } = publication;
  return (
    <div className="-mx-6 min-h-0 space-y-4 overflow-auto px-6 text-sm">
      <InspectBundle bundle={bundle} />
      {pending && !landed && !action.busy && !published && (
        <p role="status">Mainframe can’t tell yet whether this was published. Retry sends the same files again.</p>
      )}
      {unconfirmed && (
        <p role="status">
          An earlier publish of this draft may have gone through. Mainframe checks that before it publishes again.
        </p>
      )}
      <DestinationField publication={publication} existing={Boolean(base)} />
      {archived && <p role="status">Unarchive this artifact before publishing.</p>}
      {conflict && (
        <section className="space-y-2 rounded-md border border-warning p-3">
          <h3 className="font-semibold">v{conflict.version.version} was published after your draft started</h3>
          <p>Overwrite publishes your entire draft. v{conflict.version.version} stays in history.</p>
          <BundleCompare before={conflict.bundle} after={bundle} diffClassName="max-h-64" />
        </section>
      )}
      <label className="block space-y-1">
        <span>Version note</span>
        <Textarea
          data-testid="published-note"
          value={note}
          disabled={Boolean(pending)}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <ActionError error={action.error} />
    </div>
  );
}

function PublishActions({
  publication,
  leave,
  reviewLatest,
}: {
  reviewLatest?: () => void;
  publication: PublicationReview;
  leave: () => void;
}) {
  const { action, archived, conflict, destination, landed, pending, publish, published } = publication;
  const button = published
    ? 'Published'
    : landed
      ? 'Retry link'
      : pending
        ? 'Retry'
        : conflict
          ? `Overwrite v${conflict.version.version}`
          : 'Publish';
  return (
    <DialogFooter>
      {reviewLatest && (
        <>
          <p role="status" className="mr-auto text-sm">
            The draft changed.
          </p>
          <Button size="sm" data-testid="published-review-latest" disabled={action.busy} onClick={reviewLatest}>
            Review latest
          </Button>
        </>
      )}
      <Button size="sm" variant="outline" data-testid="published-cancel" disabled={action.busy} onClick={leave}>
        {pending ? 'Close' : conflict ? `Keep v${conflict.version.version}` : 'Cancel'}
      </Button>
      <Button
        size="sm"
        variant={conflict || pending?.overwrite ? 'destructive' : 'default'}
        data-testid="published-submit"
        busy={action.busy}
        disabled={!!reviewLatest || published || (!pending && archived)}
        disabledReason={pending || destination.value ? undefined : 'Choose where to publish first'}
        onClick={publish}
      >
        {button}
      </Button>
    </DialogFooter>
  );
}

function PublishReview(props: Props) {
  const [{ draft, base }, setReview] = useState(() => ({ draft: props.draft, base: props.base }));
  const publication = usePublication({ ...props, draft, base });
  const changed =
    !publication.pending &&
    (draft.revision !== props.draft.revision ||
      base?.version !== props.base?.version ||
      base?.artifactId !== props.base?.artifactId);
  function reviewLatest() {
    setReview({ draft: props.draft, base: props.base });
    publication.destination.refresh();
  }
  const { leave, keepOpen, shown } = useUnsavedForm({
    // A publish that was never answered is stored with its note.
    changed: !publication.pending && !!publication.note.trim(),
    saving: publication.action.busy,
    notice: `${props.draft.title} wasn’t published`,
    onClose: props.onClose,
  });
  return (
    <Dialog open={shown} onOpenChange={(open) => !open && leave()}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={keepOpen}
        className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Publish</DialogTitle>
          <DialogDescription>Everyone in this project can open it, with its earlier versions.</DialogDescription>
        </DialogHeader>
        <ReviewBody publication={publication} base={base} />
        <PublishActions
          reviewLatest={changed ? reviewLatest : undefined}
          publication={publication}
          leave={() => leave()}
        />
      </DialogContent>
    </Dialog>
  );
}

export function PublishDialog(props: Props) {
  const reviewKey = JSON.stringify(props.scope);
  return <PublishReview key={reviewKey} {...props} />;
}
