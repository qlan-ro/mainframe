import { useCallback, useState } from 'react';
import { LinkIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { PublishedLibraryProps } from './PublishedLibrary';
import { ArtifactHistory } from './ArtifactHistory';
import { ArtifactSettings } from './ArtifactSettings';
import { VersionActivity, memberName } from './VersionActivity';
import { BundlePreview } from './BundlePreview';
import { ActionError, ReadState } from './Fields';
import { artifactLink } from './artifact-link';
import { useAction, useRead } from './requests';

type Selection = { artifactId: string; version?: number; activity?: 'reviews' };
type Props = PublishedLibraryProps & { selection: Selection; onOpen: (selection: Selection) => void };

function Settings({
  snapshot,
  api,
  onChanged,
}: Pick<Props, 'api' | 'onChanged'> & { snapshot: CloudArtifactSnapshot }) {
  const folders = useRead(useCallback(() => api.folders(), [api]));
  return folders.value ? (
    <ArtifactSettings api={api} artifact={snapshot.artifact} folders={folders.value} onChanged={onChanged} />
  ) : (
    <ReadState {...folders} />
  );
}

function CopyLinks({ busy, copy }: { busy: boolean; copy: (fixed: boolean) => void }) {
  return (
    <>
      <Button size="sm" variant="ghost" data-testid="published-copy-link" disabled={busy} onClick={() => copy(false)}>
        <LinkIcon aria-hidden />
        Copy artifact link
      </Button>
      <Button size="sm" variant="ghost" data-testid="published-copy-version" disabled={busy} onClick={() => copy(true)}>
        <LinkIcon aria-hidden />
        Copy version link
      </Button>
    </>
  );
}

function DetailFeedback({ notice, error }: { notice: string; error: string }) {
  return (
    <>
      {notice && (
        <p role="status" className="text-xs text-muted-foreground">
          {notice}
        </p>
      )}
      <ActionError error={error} />
    </>
  );
}

function DetailActions({
  snapshot,
  onDraft,
  onOpen,
}: Pick<Props, 'onDraft' | 'onOpen'> & { snapshot: CloudArtifactSnapshot }) {
  const { artifact, version } = snapshot;
  const latest = artifact.latestVersion === version.version;
  const action = useAction();
  const [notice, setNotice] = useState('');
  function copy(fixed: boolean) {
    void action.run(async () => {
      const link = artifactLink(artifact.projectId, artifact.id, fixed ? version.version : undefined);
      await navigator.clipboard.writeText(link);
      setNotice(fixed ? `Link to v${version.version} copied` : 'Artifact link copied');
    });
  }
  function openDraft() {
    void action.run(async () => {
      await onDraft(snapshot);
      setNotice('Private draft created');
    });
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!latest && (
          <Button
            size="sm"
            variant="outline"
            data-testid="published-latest"
            onClick={() => onOpen({ artifactId: artifact.id })}
          >
            Back to latest
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          data-testid="published-start-draft"
          disabled={action.busy}
          onClick={openDraft}
        >
          {latest ? 'Edit as private draft' : `Restore v${version.version} as draft`}
        </Button>
        <CopyLinks busy={action.busy} copy={copy} />
      </div>
      <DetailFeedback notice={notice} error={action.error} />
    </>
  );
}

function DetailHeader(props: Pick<Props, 'onDraft' | 'members' | 'onOpen'> & { snapshot: CloudArtifactSnapshot }) {
  const { artifact, version } = props.snapshot;
  return (
    <header className="space-y-2">
      <h2 className="break-words text-title font-semibold">{artifact.title}</h2>
      <p className="text-xs text-muted-foreground">
        v{version.version} · {memberName(props.members, version.authorId)} ·{' '}
        {new Date(version.createdAt).toLocaleString()}
        {artifact.archived && ' · Archived'}
      </p>
      {artifact.latestVersion !== version.version && (
        <p className="text-sm text-muted-foreground">
          You’re viewing v{version.version}. The latest is v{artifact.latestVersion}.
        </p>
      )}
      <DetailActions {...props} />
    </header>
  );
}

const PANELS = ['Preview', 'History', 'Activity', 'Settings'] as const;

function OpenArtifact({ snapshot, ...props }: Props & { snapshot: CloudArtifactSnapshot }) {
  const [panel, setPanel] = useState<(typeof PANELS)[number]>(props.selection.activity ? 'Activity' : 'Preview');
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <DetailHeader {...props} snapshot={snapshot} />
      <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="group" aria-label="Artifact view">
        {PANELS.map((item) => (
          <Button
            key={item}
            size="sm"
            variant={panel === item ? 'secondary' : 'ghost'}
            aria-pressed={panel === item}
            data-testid={`published-panel-${item.toLowerCase()}`}
            onClick={() => setPanel(item)}
          >
            {item}
          </Button>
        ))}
      </div>
      {panel === 'Preview' && <BundlePreview bundle={snapshot.bundle} />}
      {panel === 'History' && (
        <ArtifactHistory
          api={props.api}
          snapshot={snapshot}
          members={props.members}
          onOpen={(version) => {
            props.onOpen({ artifactId: snapshot.artifact.id, version });
            setPanel('Preview');
          }}
        />
      )}
      {panel === 'Activity' && <VersionActivity {...props} snapshot={snapshot} initial={props.selection.activity} />}
      {panel === 'Settings' && <Settings api={props.api} snapshot={snapshot} onChanged={props.onChanged} />}
    </div>
  );
}

export function ArtifactDetail({ api, selection, onChanged, ...props }: Props) {
  const { artifactId, version } = selection;
  const result = useRead(
    useCallback(
      () => (version === undefined ? api.latest(artifactId) : api.version({ artifactId, version })),
      [api, artifactId, version],
    ),
  );
  if (result.error || !result.value) return <ReadState {...result} />;
  return (
    <OpenArtifact
      key={result.value.version.version}
      {...props}
      api={api}
      selection={selection}
      snapshot={result.value}
      onChanged={() => {
        result.retry();
        onChanged();
      }}
    />
  );
}
