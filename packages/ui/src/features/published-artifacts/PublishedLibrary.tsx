import { useCallback, useDeferredValue, useState } from 'react';
import { ArrowLeftIcon, FileIcon, FolderIcon } from 'lucide-react';
import type {
  CloudArtifact,
  CloudArtifactsApi,
  CloudArtifactSnapshot,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudIssue, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Choice, ActionError, ReadState } from './Fields';
import { ArtifactDetail } from './ArtifactDetail';
import { useAction, useRead } from './requests';

type VersionRef = { artifactId: string; version?: number };
export type PublishedLibraryProps = {
  api: CloudArtifactsApi;
  members: CloudMember[];
  issues: CloudIssue[];
  membershipId: string;
  onDraft: (snapshot: CloudArtifactSnapshot) => Promise<void>;
  onChanged: () => void;
  initialVersion?: VersionRef;
};

type Selection = { artifactId: string; version?: number; activity?: 'reviews' };

function NewFolder({ api, onChanged }: Pick<PublishedLibraryProps, 'api' | 'onChanged'>) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const action = useAction();
  if (!open)
    return (
      <Button size="sm" variant="outline" data-testid="published-new-folder" onClick={() => setOpen(true)}>
        New folder
      </Button>
    );
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void action.run(async () => {
          await api.createFolder(name.trim());
          setName('');
          setOpen(false);
          onChanged();
        });
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Folder name"
          data-testid="published-folder-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button size="sm" type="submit" data-testid="published-create-folder" disabled={action.busy || !name.trim()}>
          Create folder
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid="published-cancel-folder"
          disabled={action.busy}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
      <ActionError error={action.error} />
    </form>
  );
}

function ReviewInbox({
  api,
  members,
  membershipId,
  onOpen,
}: Pick<PublishedLibraryProps, 'api' | 'members' | 'membershipId'> & { onOpen: (ref: Selection) => void }) {
  const reviews = useRead(
    useCallback(() => api.reviews(), [api]),
    true,
  );
  const pending = reviews.value?.filter((review) => review.reviewerId === membershipId && !review.reviewedAt);
  return (
    <section className="space-y-2">
      <h3 className="text-title font-semibold">Review requests</h3>
      {!pending ? (
        <ReadState {...reviews} />
      ) : pending.length === 0 ? (
        <p className="text-muted-foreground">No reviews waiting for you.</p>
      ) : (
        <ul className="divide-y divide-border">
          {pending.map((review) => (
            <li key={review.id} className="py-2">
              <Button
                size="sm"
                variant="outline"
                data-testid={`published-inbox-${review.id}`}
                onClick={() => onOpen({ artifactId: review.artifactId, version: review.version, activity: 'reviews' })}
              >
                Open v{review.version}
              </Button>
              <span className="ml-2 text-muted-foreground">
                {members.find(({ membershipId }) => membershipId === review.authorId)?.name ?? 'Former member'}
              </span>
              {review.note && <p className="mt-1 whitespace-pre-wrap break-words">{review.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type ShelfProps = Pick<PublishedLibraryProps, 'api' | 'members' | 'membershipId' | 'onChanged'> & {
  onOpen: (selection: Selection) => void;
};

function ShelfResults({
  api,
  members,
  archived,
  q,
  revision,
  onOpen,
}: Pick<ShelfProps, 'api' | 'members' | 'onOpen'> & {
  archived: boolean;
  q: string;
  revision: number;
}) {
  const result = useRead(
    useCallback(async () => {
      const [folders, artifacts] = await Promise.all([api.folders(), api.list({ q, archived })]);
      return { folders, artifacts, revision };
    }, [api, archived, q, revision]),
    true,
  );
  if (!result.value) return <ReadState {...result} />;
  const { folders, artifacts } = result.value;
  const groups = [{ id: null, name: archived ? 'Archived' : 'Shared library' }, ...folders];
  return (
    <div className="space-y-4">
      {artifacts.length === 0 && (
        <p className="text-muted-foreground">
          {q ? 'No matching artifacts.' : archived ? 'No archived artifacts.' : 'No artifacts have been published.'}
        </p>
      )}
      {groups.map((group) => {
        const items = artifacts.filter((artifact) => artifact.folderId === group.id);
        if (!items.length && (q || archived || group.id === null)) return null;
        return <FolderGroup key={group.id ?? 'root'} group={group} items={items} members={members} onOpen={onOpen} />;
      })}
    </div>
  );
}

function FolderGroup({
  group,
  items,
  members,
  onOpen,
}: Pick<ShelfProps, 'members' | 'onOpen'> & {
  group: { name: string };
  items: CloudArtifact[];
}) {
  return (
    <section aria-label={group.name}>
      <h3 className="flex items-center gap-2 break-all pb-2 text-title font-semibold">
        <FolderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {group.name}
      </h3>
      {items.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {items.map((artifact) => (
            <li key={artifact.id}>
              <Button
                className="h-auto w-full justify-start gap-3 whitespace-normal px-3 py-2 text-left"
                variant="ghost"
                data-testid={`published-item-${artifact.id}`}
                onClick={() => onOpen({ artifactId: artifact.id })}
              >
                <FileIcon className="text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 break-words">{artifact.title}</span>
                <span className="text-xs text-muted-foreground">
                  v{artifact.latestVersion} ·{' '}
                  {members.find(({ membershipId }) => membershipId === artifact.authorId)?.name ?? 'Former member'}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pl-6 text-muted-foreground">Empty folder</p>
      )}
    </section>
  );
}

function LibraryView({ view, onChange }: { view: string; onChange: (view: string) => void }) {
  return (
    <Choice
      aria-label="Library view"
      data-testid="published-library-view"
      value={view}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="shared">Shared</option>
      <option value="archived">Archived</option>
      <option value="reviews">Reviews for me</option>
    </Choice>
  );
}

function LibraryShelf({ api, members, membershipId, onOpen, onChanged }: ShelfProps) {
  const [view, setView] = useState('shared');
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const q = useDeferredValue(query.trim());
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title font-semibold">Published artifacts</h2>
        <NewFolder
          api={api}
          onChanged={() => {
            setRevision((n) => n + 1);
            onChanged();
          }}
        />
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <LibraryView view={view} onChange={setView} />
        {view !== 'reviews' && (
          <Input
            className="min-w-32 flex-1"
            type="search"
            aria-label="Search artifacts"
            placeholder="Search all folders"
            data-testid="published-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
      </div>
      {view === 'reviews' ? (
        <ReviewInbox api={api} members={members} membershipId={membershipId} onOpen={onOpen} />
      ) : (
        <ShelfResults
          api={api}
          members={members}
          archived={view === 'archived'}
          q={q}
          revision={revision}
          onOpen={onOpen}
        />
      )}
    </>
  );
}

function Library({ initialVersion, ...props }: PublishedLibraryProps) {
  const [selection, setSelection] = useState<Selection | undefined>(initialVersion);
  return (
    <section
      aria-label="Published artifacts"
      className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-auto px-4 py-3 text-sm"
    >
      {selection ? (
        <>
          <Button
            className="self-start"
            size="sm"
            variant="ghost"
            data-testid="published-back"
            onClick={() => setSelection(undefined)}
          >
            <ArrowLeftIcon aria-hidden />
            Library
          </Button>
          <ArtifactDetail key={selection.artifactId} {...props} selection={selection} onOpen={setSelection} />
        </>
      ) : (
        <LibraryShelf {...props} onOpen={setSelection} />
      )}
    </section>
  );
}

export function PublishedLibrary(props: PublishedLibraryProps) {
  return <Library key={JSON.stringify([props.membershipId, props.initialVersion])} {...props} />;
}
