import { Eye, FileText, Folder } from 'lucide-react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { ArtifactMenu, type ArtifactActions } from '../published-artifacts/ArtifactMenu';
import { memberName } from '../published-artifacts/members';
import type { Shelf } from '../published-artifacts/use-shelf';
import { formatCompactTime } from '../sessions/compact-time';
import { LibraryRow, LibrarySection } from './LibraryRow';

interface Props extends Omit<ArtifactActions, 'folders'> {
  shelf: Shelf;
  /** Lowercase; empty shows everything. */
  query: string;
  now: number;
  onOpen: (artifactId: string, version?: number) => void;
}

/** Row menus stay out of the way until the row is hovered, focused or open. */
const ON_HOVER =
  'opacity-0 group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100';

function ArtifactRows({ items, shelf, now, onOpen, ...actions }: Omit<Props, 'query'> & { items: CloudArtifact[] }) {
  return (
    <ul>
      {items.map((artifact) => (
        <LibraryRow
          key={artifact.id}
          icon={FileText}
          title={artifact.title}
          meta={`v${artifact.latestVersion} · ${memberName(actions.members, artifact.authorId)} · ${formatCompactTime(Date.parse(artifact.publishedAt), now)}`}
          testId={`published-item-${artifact.id}`}
          onOpen={() => onOpen(artifact.id)}
          menu={<ArtifactMenu {...actions} folders={shelf.folders} artifact={artifact} className={ON_HOVER} />}
        />
      ))}
    </ul>
  );
}

function Waiting({ shelf, query, members, now, onOpen }: Props) {
  const titles = new Map([...shelf.active, ...shelf.archived].map((a) => [a.id, a.title]));
  const rows = shelf.waiting
    .map((review) => ({ review, title: titles.get(review.artifactId) ?? 'Artifact' }))
    .filter(({ title }) => title.toLowerCase().includes(query));
  if (!rows.length) return null;
  return (
    <LibrarySection title="Waiting for your review">
      <ul>
        {rows.map(({ review, title }) => (
          <LibraryRow
            key={review.id}
            icon={Eye}
            title={title}
            meta={`v${review.version} · ${memberName(members, review.authorId)} · ${formatCompactTime(Date.parse(review.createdAt), now)}`}
            testId={`published-inbox-${review.id}`}
            onOpen={() => onOpen(review.artifactId, review.version)}
          />
        ))}
      </ul>
    </LibrarySection>
  );
}

export function SharedSections(props: Props) {
  const { shelf, query } = props;
  const matches = (artifact: CloudArtifact) => artifact.title.toLowerCase().includes(query);
  const active = shelf.active.filter(matches);
  const loose = active.filter((a) => !shelf.folders.some((f) => f.id === a.folderId));
  const folders = shelf.folders
    .map((folder) => ({ ...folder, items: active.filter((a) => a.folderId === folder.id) }))
    .filter((folder) => !query || folder.items.length);
  const empty = !loose.length && !folders.length;
  return (
    <>
      <Waiting {...props} />
      {!(query && empty) && (
        <LibrarySection title="Shared" note="Everyone in this project">
          {empty && <p className="px-2 text-sm text-muted-foreground">Nothing published yet.</p>}
          <ArtifactRows {...props} items={loose} />
          {folders.map((folder) => (
            <section key={folder.id} aria-label={folder.name}>
              <h4 className="flex h-8 items-center gap-2.5 px-2 text-sm font-medium text-ink-secondary">
                <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{folder.name}</span>
              </h4>
              <div className="pl-6">
                {folder.items.length ? (
                  <ArtifactRows {...props} items={folder.items} />
                ) : (
                  <p className="px-2.5 pb-1 text-sm text-muted-foreground">Nothing published here yet.</p>
                )}
              </div>
            </section>
          ))}
        </LibrarySection>
      )}
    </>
  );
}

export function ArchivedSection(props: Props) {
  const items = props.shelf.archived.filter((a) => a.title.toLowerCase().includes(props.query));
  if (!items.length) return null;
  return (
    <LibrarySection title="Archived" note="Links still open these">
      <ArtifactRows {...props} items={items} />
    </LibrarySection>
  );
}
