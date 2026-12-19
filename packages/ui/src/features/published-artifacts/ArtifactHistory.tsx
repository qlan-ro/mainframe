import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import type {
  CloudArtifactsApi,
  CloudArtifactSnapshot,
  CloudArtifactVersion,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { BundleCompare } from './BundleCompare';
import { Choice, ReadState } from './Fields';
import { useRead } from './requests';
import { memberName } from './VersionActivity';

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
  onOpen,
}: {
  api: CloudArtifactsApi;
  snapshot: CloudArtifactSnapshot;
  members: CloudMember[];
  onOpen: (version: number) => void;
}) {
  const [compare, setCompare] = useState(0);
  const { id, latestVersion } = snapshot.artifact;
  const history = useRead(
    useCallback(async () => ({ versions: await api.history(id), latestVersion }), [api, id, latestVersion]),
  );
  if (!history.value) return <ReadState {...history} />;
  const { versions } = history.value;
  return (
    <section className="space-y-3">
      {versions.length > 1 && (
        <label className="flex flex-wrap items-center gap-2">
          Compare v{snapshot.version.version} with
          <Choice
            data-testid="published-compare-version"
            value={compare}
            onChange={(event) => setCompare(Number(event.target.value))}
          >
            <option value={0}>Select a version</option>
            {versions
              .filter(({ version }) => version !== snapshot.version.version)
              .map(({ version }) => (
                <option key={version} value={version}>
                  v{version}
                </option>
              ))}
          </Choice>
        </label>
      )}
      {compare !== 0 && <CompareVersion api={api} snapshot={snapshot} version={compare} />}
      <HistoryList versions={versions} latestVersion={latestVersion} members={members} onOpen={onOpen} />
    </section>
  );
}

function HistoryList({
  versions,
  latestVersion,
  members,
  onOpen,
}: {
  versions: CloudArtifactVersion[];
  latestVersion: number;
  members: CloudMember[];
  onOpen: (version: number) => void;
}) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {versions.map((item) => (
        <li className="space-y-1 px-3 py-2" key={item.version}>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              data-testid={`published-version-${item.version}`}
              onClick={() => onOpen(item.version)}
            >
              Open v{item.version}
            </Button>
            <span className="text-xs text-muted-foreground">
              {memberName(members, item.authorId)} · {new Date(item.createdAt).toLocaleString()}
              {item.version === latestVersion && ' · Latest'}
              {item.overwrite && ' · Overwrite'}
            </span>
          </div>
          {item.note && <p className="whitespace-pre-wrap break-words">{item.note}</p>}
        </li>
      ))}
    </ul>
  );
}
