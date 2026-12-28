import { StateRow } from '@/features/shared/StateRow';
import { Lock, ServerOff } from 'lucide-react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { workerLabel } from '@/features/projects/placement/worker-client';
import { formatCompactTime } from '../sessions/compact-time';
import { DraftMenu } from './DraftMenu';
import { LibraryRow, LibrarySection, ON_HOVER } from './LibraryRow';
import type { DraftEntry, useDrafts } from './use-drafts';

interface Props {
  drafts: Pick<ReturnType<typeof useDrafts>, 'drafts' | 'loading' | 'error' | 'reload'>;
  /** Some drafts are found through the row of what was published from them. */
  othersAbove: boolean;
  published: CloudArtifact[];
  /** Lowercase; empty shows everything. */
  query: string;
  now: number;
  onOpen: (entry: DraftEntry) => void;
}

function draftMeta({ draft, source, offline }: DraftEntry, published: CloudArtifact[], now: number) {
  const time = formatCompactTime(Date.parse(draft.updatedAt), now);
  if (offline) return `${workerLabel(source.workerId)} is offline · ${time}`;
  if (!draft.base) return time;
  const { artifactId, version } = draft.base;
  const latest = published.find((a) => a.id === artifactId)?.latestVersion ?? version;
  return `${latest > version ? `v${latest} is newer · ` : ''}From v${version} · ${time}`;
}

export function PrivateSection({ drafts, othersAbove, published, query, now, onOpen }: Props) {
  const rows = drafts.drafts.filter(({ draft }) => draft.title.toLowerCase().includes(query));
  if ((query || othersAbove) && !rows.length && !drafts.error) return null;
  return (
    <LibrarySection title="Private" note="Only you">
      {drafts.error && (
        <div className="px-2" data-testid="artifact-library-list-error">
          <StateRow
            state="failed"
            message="Couldn’t load private drafts"
            reason={drafts.error}
            onRetry={drafts.reload}
            testId="artifact-library-list-retry"
          />
        </div>
      )}
      {drafts.loading && !rows.length ? (
        <div className="px-2">
          <StateRow
            state="loading"
            message="Loading drafts…"
            onRetry={drafts.reload}
            testId="artifact-library-loading-retry"
          />
        </div>
      ) : (
        !rows.length && !drafts.error && <p className="px-2 text-sm text-muted-foreground">No private drafts.</p>
      )}
      <ul>
        {rows.map((entry) => (
          <LibraryRow
            key={entry.source.workerId + entry.draft.id}
            icon={entry.offline ? ServerOff : Lock}
            iconLabel={entry.offline ? 'Private, offline' : 'Private'}
            muted={entry.offline}
            title={entry.draft.title}
            meta={draftMeta(entry, published, now)}
            testId={`artifact-library-draft-${entry.draft.id}`}
            onOpen={() => onOpen(entry)}
            menu={
              !entry.offline && (
                <DraftMenu source={entry.source} draft={entry.draft} className={ON_HOVER} onDiscarded={drafts.reload} />
              )
            }
          />
        ))}
      </ul>
    </LibrarySection>
  );
}
