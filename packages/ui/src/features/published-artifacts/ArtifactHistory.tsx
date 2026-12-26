import { useCallback, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  CloudArtifactsApi,
  CloudArtifactSnapshot,
  CloudArtifactVersion,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { formatDateTime } from '../cloud-team/cloud-errors';
import { BundleCompare } from './BundleCompare';
import { Choice, ReadState } from './Fields';
import { useRead } from './requests';
import { memberName } from './members';

function CompareVersion({
  api,
  snapshot,
  version,
}: {
  api: CloudArtifactsApi;
  snapshot: CloudArtifactSnapshot;
  version: number;
}) {
  const artifactId = snapshot.artifact.id;
  const other = useRead(useCallback(() => api.version({ artifactId, version }), [api, artifactId, version]));
  if (!other.value) return <ReadState {...other} />;
  const olderFirst = version < snapshot.version.version;
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">
        v{Math.min(version, snapshot.version.version)} → v{Math.max(version, snapshot.version.version)}
      </h3>
      <BundleCompare
        before={olderFirst ? other.value.bundle : snapshot.bundle}
        after={olderFirst ? snapshot.bundle : other.value.bundle}
      />
    </section>
  );
}

export function ArtifactHistory({
  api,
  snapshot,
  members,
  busy,
  onOpen,
  onRestore,
}: {
  api: CloudArtifactsApi;
  snapshot: CloudArtifactSnapshot;
  members: CloudMember[];
  busy: boolean;
  onOpen: (version: number) => void;
  /** Starts a private draft from an older version. */
  onRestore: (version: number) => void;
}) {
  const [compare, setCompare] = useState(0);
  const { id, latestVersion } = snapshot.artifact;
  const history = useRead(
    useCallback(async () => ({ versions: await api.history(id), latestVersion }), [api, id, latestVersion]),
  );
  if (!history.value)
    return (
      <div className="p-4">
        <ReadState {...history} />
      </div>
    );
  const { versions } = history.value;
  return (
    <section aria-label="History" className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-3 text-sm">
      <HistoryList
        versions={versions}
        current={snapshot.version.version}
        latestVersion={latestVersion}
        members={members}
        busy={busy}
        onOpen={onOpen}
        onRestore={onRestore}
      />
      {versions.length > 1 && (
        <label className="flex flex-wrap items-center gap-2">
          Compare v{snapshot.version.version} with
          <Choice
            label="Compare with"
            testId="published-compare-version"
            options={[
              { value: '', label: 'Select a version' },
              ...versions
                .filter(({ version }) => version !== snapshot.version.version)
                .map(({ version }) => ({ value: String(version), label: `v${version}` })),
            ]}
            value={compare === 0 ? '' : String(compare)}
            onChange={(version) => setCompare(Number(version))}
          />
        </label>
      )}
      {compare !== 0 && <CompareVersion api={api} snapshot={snapshot} version={compare} />}
    </section>
  );
}

interface ListProps {
  versions: CloudArtifactVersion[];
  current: number;
  latestVersion: number;
  members: CloudMember[];
  busy: boolean;
  onOpen: (version: number) => void;
  onRestore: (version: number) => void;
}

function HistoryList({ versions, current, latestVersion, members, busy, onOpen, onRestore }: ListProps) {
  return (
    <ul className="divide-y divide-border">
      {versions.map((item) => (
        <li className="flex items-center gap-3 py-2" key={item.version}>
          <span className="w-8 shrink-0 font-medium tabular-nums">v{item.version}</span>
          <div className="min-w-0 flex-1">
            <p className="wrap-anywhere whitespace-pre-wrap">{item.note || 'No note'}</p>
            <p className="text-meta text-muted-foreground">
              {memberName(members, item.authorId)} · {formatDateTime(item.createdAt)}
              {item.overwrite && ' · Replaced a newer version'}
            </p>
          </div>
          {item.version === latestVersion ? (
            <Badge variant="secondary">Latest</Badge>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              data-testid={`published-restore-${item.version}`}
              disabled={busy}
              onClick={() => onRestore(item.version)}
            >
              Restore as a draft
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            data-testid={`published-version-${item.version}`}
            disabledReason={item.version === current ? 'This version is on screen' : undefined}
            onClick={() => onOpen(item.version)}
          >
            {item.version === current ? 'Open now' : 'Open'}
          </Button>
        </li>
      ))}
    </ul>
  );
}
