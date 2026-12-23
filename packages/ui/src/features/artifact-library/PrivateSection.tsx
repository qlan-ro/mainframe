import { AlertCircleIcon, Lock, RefreshCwIcon, ServerOff } from 'lucide-react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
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
        <Alert variant="fail" data-testid="artifact-library-list-error">
          <AlertCircleIcon />
          <AlertTitle>Couldn’t load private drafts</AlertTitle>
          <AlertDescription>
            <p>{drafts.error}</p>
            <Button size="xs" variant="outline" data-testid="artifact-library-list-retry" onClick={drafts.reload}>
              <RefreshCwIcon />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {drafts.loading && !rows.length ? (
        <p role="status" className="flex items-center gap-2 px-2 text-sm text-muted-foreground">
          <Spinner className="size-3.5" />
          Loading drafts…
        </p>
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
