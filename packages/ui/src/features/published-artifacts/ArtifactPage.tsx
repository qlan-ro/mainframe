import { useLeavePage } from '../artifact-library/tab-context';
/** One published version: its actions bar over the page, its history or its comments. */
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Code, Eye, Link, MessageSquare, Pencil } from 'lucide-react';
import type { CloudArtifact, CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudIssue } from '@qlan-ro/mainframe-client-core/api/cloud';
import { VersionMenu } from './VersionMenu';
import { Hint } from '@/components/ui/hint';
import { InputGroupButton } from '@/components/ui/input-group';
import { Toggle } from '@/components/ui/toggle';
import type { ArtifactPreviewsApi } from '@/lib/api/artifact-previews';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { ArtifactBar } from '../artifact-library/ArtifactBar';
import { DraftPreview } from '../artifact-library/DraftPreview';
import { decodeDraftFile } from '../artifact-library/draft-files';
import { isChanged } from '../artifact-library/own-draft';
import type { PageRun } from '../artifact-library/RunningPage';
import { InteractiveToggle, useInteractive } from '../artifact-library/use-interactive';
import { ArtifactBanners } from './ArtifactBanners';
import { ArtifactHistory } from './ArtifactHistory';
import { ArtifactMenu, type ArtifactActions } from './ArtifactMenu';
import { copyArtifactLink } from './artifact-link';
import { ActionError, ReadState } from './Fields';
import { type CommentDraft, useAction, useCommentDraft, useRead } from './requests';
import { VersionComments } from './VersionComments';

type View = 'preview' | 'edit' | 'history' | 'comments';

interface Props extends ArtifactActions {
  /** Absent when the active worker can't run pages. */
  previews: ArtifactPreviewsApi | undefined;
  artifactId: string;
  /** The latest version when absent. */
  version?: number;
  initialView?: 'comments' | 'history';
  issues: CloudIssue[];
  /** This member's private draft of the artifact. */
  draft?: ArtifactDraftSummary;
  onOpenDraft?: () => void;
  /** Whether there is one isn't known yet. */
  findingDraft: boolean;
  onVersion: (version?: number) => void;
  /** Whether a comment is written and not posted. */
  onDirtyChange: (dirty: boolean) => void;
  /** Opens the member's draft of the latest version, or starts one from `version`. */
  onEdit: (artifact: CloudArtifact, version: number) => Promise<void>;
  onBack: () => void;
  onClose: () => void;
}

interface Open extends Props {
  snapshot: CloudArtifactSnapshot;
  comment: CommentDraft;
  view: View;
  setView: (view: View) => void;
  onReload: () => void;
}

function useFile({ bundle, version }: CloudArtifactSnapshot, previews: Props['previews']) {
  const [path, setPath] = useState(bundle.entrypoint);
  const file = bundle.files.find((f) => f.path === path) ?? bundle.files[0] ?? null;
  const decoded = useMemo(() => (file ? decodeDraftFile(file.path, file.contentBase64) : null), [file]);
  const leave = useLeavePage();
  const [source, setSource] = useState(false);
  const running = useInteractive({
    version: `${version.artifactId}@${version.version}`,
    file: decoded,
    runnable: !!previews,
  });
  const run = useMemo<PageRun | undefined>(
    () =>
      previews && {
        previews,
        target: { kind: 'published', id: version.artifactId, version: version.version },
        bundle: { entrypoint: bundle.entrypoint, files: bundle.files },
      },
    [previews, version, bundle],
  );
  return {
    file,
    decoded,
    setPath,
    source,
    setSource: (next: boolean) => leave(() => setSource(next)),
    running,
    run: running.interactive ? run : undefined,
    isHtml: decoded?.previewKind === 'html',
  };
}

function SourceToggle({ source, setSource }: Pick<ReturnType<typeof useFile>, 'source' | 'setSource'>) {
  return (
    <Hint label={source ? 'Show the page' : 'Show source'}>
      <span className="inline-flex">
        <Toggle
          size="sm"
          className="h-6 min-w-6 px-1.5 [&_svg:not([class*='size-'])]:size-3.5"
          aria-label="Source"
          data-testid="artifact-source"
          pressed={source}
          onPressedChange={setSource}
        >
          <Code aria-hidden />
        </Toggle>
      </span>
    </Hint>
  );
}

function CopyLink({ artifact, version }: Pick<CloudArtifactSnapshot, 'artifact' | 'version'>) {
  const old = version.version === artifact.latestVersion ? undefined : version.version;
  const label = old ? `Copy link to v${old}` : 'Copy link';
  return (
    <Hint label={label}>
      <InputGroupButton
        size="icon-xs"
        aria-label={label}
        data-testid="artifact-copy-link"
        onClick={() => void copyArtifactLink(artifact, old)}
      >
        <Link />
      </InputGroupButton>
    </Hint>
  );
}

function PageBar({
  view,
  setView,
  file,
  edit,
  ...props
}: Open & {
  file: ReturnType<typeof useFile>;
  edit: { busy: boolean; run: () => void };
}) {
  const { snapshot, draft } = props;
  const { artifact, version, bundle, comments } = snapshot;
  const views = [
    { value: 'preview' as const, label: 'Preview', icon: Eye },
    { value: 'edit' as const, label: 'Edit', icon: Pencil },
    {
      value: 'comments' as const,
      label: 'Comments',
      icon: MessageSquare,
      count: comments.filter((c) => !c.resolvedAt).length,
    },
  ];
  return (
    <ArtifactBar
      title={artifact.title}
      files={bundle.files.map((f) => f.path)}
      path={file.file?.path}
      onPath={file.setPath}
      views={views}
      view={view}
      onView={(next) => {
        if (next !== 'edit') return setView(next);
        if (!edit.busy && !props.findingDraft) edit.run();
      }}
      onReload={props.onReload}
      onBack={props.onBack}
      onClose={props.onClose}
      versionMenu={
        <VersionMenu
          api={props.api}
          members={props.members}
          updatedAt={draft?.updatedAt}
          id={artifact.id}
          current={version.version}
          draft={!draft ? 'Start a private draft' : isChanged(draft) ? 'Your changed draft' : 'Your draft'}
          disabled={edit.busy || props.findingDraft}
          edit={props.onOpenDraft ?? edit.run}
          open={(from) => props.onVersion(from)}
          compare={() => setView('history')}
        />
      }
      linkAction={<CopyLink artifact={artifact} version={version} />}
    >
      {view === 'preview' && file.isHtml && !file.source && <InteractiveToggle {...file.running} />}
      {view === 'preview' && file.isHtml && <SourceToggle {...file} />}
      <ArtifactMenu
        {...props}
        artifact={artifact}
        version={version.version}
        file={file.decoded ? { title: artifact.title, bundle, file: file.decoded } : undefined}
      />
    </ArtifactBar>
  );
}

function OpenArtifact(props: Open) {
  const { snapshot, view, setView, onEdit, onVersion } = props;
  const { artifact, version } = snapshot;
  const file = useFile(snapshot, props.previews);
  const action = useAction();
  const leave = useLeavePage();
  function show(next: View) {
    setView(next);
    if (next === 'comments') props.onReload();
  }
  function open(from: number) {
    setView('preview');
    onVersion(from);
  }
  const edit = (from: number) => void action.run(() => onEdit(artifact, from));
  return (
    <>
      <PageBar
        {...props}
        setView={(next) => leave(() => show(next))}
        file={file}
        edit={{ busy: action.busy, run: () => edit(artifact.latestVersion) }}
      />
      {action.error && (
        <div className="border-b border-border px-4 py-2">
          <ActionError error={action.error} />
        </div>
      )}
      <ArtifactBanners
        {...props}
        busy={action.busy}
        onLatest={() => onVersion()}
        onRestore={() => edit(version.version)}
      />
      {view === 'preview' &&
        (file.file && file.decoded ? (
          <DraftPreview
            key={file.file.path}
            bundle={snapshot.bundle}
            file={file.file}
            decoded={file.decoded}
            run={file.run}
            source={file.source}
          />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">This version has no files.</p>
        ))}
      {view === 'history' && <ArtifactHistory {...props} onOpen={open} onRestore={edit} busy={action.busy} />}
      {view === 'comments' && <VersionComments {...props} />}
    </>
  );
}

function ReloadableArtifact(props: Open) {
  const { snapshot } = props;
  const [shown, setShown] = useState(snapshot);
  const leave = useLeavePage();
  const changed = shown.version.version !== snapshot.version.version;
  if (!changed && shown !== snapshot) setShown(snapshot);
  const replace = useEffectEvent(() => leave(() => setShown(snapshot)));
  useEffect(() => {
    if (changed) replace();
  }, [changed, snapshot]);
  return <OpenArtifact key={shown.version.version} {...props} snapshot={shown} />;
}

export function ArtifactPage(props: Props) {
  const { api, artifactId, version, onChanged, onBack, onClose } = props;
  const comment = useCommentDraft(props.onDirtyChange, JSON.stringify([props.membershipId, artifactId, version]));
  const [view, setView] = useState<View>(comment.body ? 'comments' : (props.initialView ?? 'preview'));
  const result = useRead(
    useCallback(
      () => (version === undefined ? api.latest(artifactId) : api.version({ artifactId, version })),
      [api, artifactId, version],
    ),
  );
  if (!result.value)
    return (
      <>
        <ArtifactBar title="Artifact" onBack={onBack} onClose={onClose} />
        <div className="p-4">
          <ReadState {...result} />
        </div>
      </>
    );
  return (
    <ReloadableArtifact
      {...props}
      snapshot={result.value}
      comment={comment}
      view={view}
      setView={setView}
      onReload={result.retry}
      onChanged={() => {
        result.retry();
        onChanged();
      }}
    />
  );
}
