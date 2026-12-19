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
import { ActionError, Choice, FolderOptions, ReadState } from './Fields';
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
        {inspect ? 'Hide file preview' : 'Inspect files'}
      </Button>
      {inspect && <BundlePreview bundle={bundle} />}
    </>
  );
}

function DestinationField({ publication, existing }: { publication: PublicationReview; existing: boolean }) {
  const { destination, folder, folders, latest, pending, setFolder } = publication;
  if (!destination.value) return <ReadState {...destination} />;
  return existing ? (
    <p>Destination · {folders?.find(({ id }) => id === latest?.artifact.folderId)?.name ?? 'Shared library'}</p>
  ) : (
    <label className="flex flex-wrap items-center gap-2">
      Destination
      <Choice
        data-testid="published-destination"
        value={folder}
        disabled={Boolean(pending)}
        onChange={(event) => setFolder(event.target.value)}
      >
        <FolderOptions folders={folders ?? []} />
      </Choice>
    </label>
  );
}

function ReviewBody({ publication, base }: { publication: PublicationReview; base: Props['base'] }) {
  const { action, archived, bundle, conflict, landed, note, pending, published, setNote } = publication;
  return (
    <div className="min-h-0 space-y-4 overflow-auto pr-1 text-sm">
      <InspectBundle bundle={bundle} />
      {pending && !action.busy && !published && (
        <p role="status">
          {landed
            ? `Version ${landed.version} is published. Retry links it to your draft without publishing again.`
            : 'Publication is unconfirmed. Retry sends the same reviewed bundle and destination.'}
        </p>
      )}
      <DestinationField publication={publication} existing={Boolean(base)} />
      {archived && <p role="status">Unarchive this artifact before publishing.</p>}
      {conflict && (
        <section className="space-y-2 rounded-md border border-warning p-3">
          <h3 className="font-semibold">v{conflict.version.version} was published after your draft started</h3>
          <p>Overwrite publishes your entire draft. v{conflict.version.version} stays in history.</p>
          <BundleCompare before={conflict.bundle} after={bundle} />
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

function PublishReview({ attemptKey, ...props }: Props & { attemptKey: string }) {
  const publication = usePublication(props, attemptKey);
  const { action, archived, conflict, destination, landed, pending, publish, published } = publication;
  const { base, onClose } = props;
  const button = published
    ? 'Published'
    : landed
      ? 'Retry link'
      : pending
        ? 'Retry publication'
        : conflict
          ? `Overwrite v${conflict.version.version}`
          : 'Publish';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Review publication</DialogTitle>
          <DialogDescription>Everyone in this project can open the published bundle and its history.</DialogDescription>
        </DialogHeader>
        <ReviewBody publication={publication} base={base} />
        <DialogFooter>
          <Button size="sm" variant="outline" data-testid="published-cancel" disabled={action.busy} onClick={onClose}>
            {pending ? 'Close' : conflict ? `Keep v${conflict.version.version}` : 'Cancel'}
          </Button>
          <Button
            size="sm"
            variant={conflict || pending?.overwrite ? 'destructive' : 'default'}
            data-testid="published-submit"
            disabled={action.busy || published || (!pending && (!destination.value || archived))}
            onClick={publish}
          >
            {action.busy ? 'Publishing…' : button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PublishDialog(props: Props) {
  const attemptKey = JSON.stringify([
    props.draft.id,
    props.draft.revision,
    props.base?.artifactId,
    props.base?.version,
  ]);
  return <PublishReview key={attemptKey} attemptKey={attemptKey} {...props} />;
}
