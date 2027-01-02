import { useLeavePage } from './tab-context';
/** An open private draft: its actions bar over the page or its text. */
import { useCallback, useMemo, useState } from 'react';
import { AlertCircleIcon, Eye, FileDiff, Pencil, MessageSquare } from 'lucide-react';
import type { ArtifactDraft, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { DraftVersions } from './DraftPage';
import { useRead } from '../published-artifacts/requests';
import { VersionMenu } from '../published-artifacts/VersionMenu';
import { AgentChangeNotice } from './AgentChangeNotice';
import { ArtifactBar } from './ArtifactBar';
import { available } from './availability';
import { DraftChanges } from './DraftChanges';
import type { DecodedDraftFile } from './draft-files';
import { DraftMenu } from './DraftMenu';
import { EditorPanel } from './DraftParts';
import { DraftPreview } from './DraftPreview';
import type { DraftSource } from './draft-source';
import { PROJECT_AWAY, type LibraryAccess } from './library-access';
import type { PageRun } from './RunningPage';
import { PublishButton, PublishDraft, type PublishedVersion } from './PublishDraft';
import { StaleConflictBanner } from './StaleConflictBanner';
import { type DraftEditor, type PendingEdits, useDraftEditor } from './use-draft-editor';
import { InteractiveToggle, useInteractive } from './use-interactive';

export type DraftViewName = 'preview' | 'edit' | 'changes';

const VIEWS = [
  { value: 'preview', label: 'Preview', icon: Eye },
  { value: 'edit', label: 'Edit', icon: Pencil },
] as const;
const CHANGES = { value: 'changes', label: 'Changes', icon: FileDiff } as const;

interface Props extends DraftVersions {
  source: DraftSource;
  draft: ArtifactDraft;
  /** The worker's revision, when it is newer than `draft`. */
  newer?: ArtifactDraftSummary;
  access: LibraryAccess | null;
  /** Why this project can't publish, for the greyed button. */
  publishBlock?: string;
  initialEdits?: PendingEdits;
  initialView: DraftViewName;
  onEditsChange: (edits: PendingEdits | null) => void;
  onUpdated: (draft: ArtifactDraft) => void;
  onPublished: (version: PublishedVersion) => void;
  onReload: () => void;
  /** Reads the latest revision without leaving this one. */
  onRefresh: () => void;
  onDiscarded: () => void;
  onBack: () => void;
  onClose: () => void;
}

function SaveActions({ editor }: { editor: DraftEditor }) {
  const { dirty, saving, conflict, save, discard } = editor;
  return (
    <>
      {dirty && (
        <Button size="xs" variant="ghost" data-testid="artifact-library-discard" disabled={saving} onClick={discard}>
          Discard
        </Button>
      )}
      <Button
        size="xs"
        variant="outline"
        data-testid="artifact-library-save"
        busy={saving}
        disabledReason={conflict ? 'Choose which version to keep first' : dirty ? undefined : 'Everything is saved'}
        onClick={() => void save()}
      >
        {dirty ? 'Save' : 'Saved'}
      </Button>
    </>
  );
}

function EditorProblems({ editor }: { editor: DraftEditor }) {
  const { saveError, conflict, edits, saving, loadLatest, save, discard } = editor;
  if (!saveError && !conflict) return null;
  return (
    <div className="flex max-h-3/5 shrink-0 flex-col gap-3 overflow-auto border-b border-border p-4">
      {saveError && (
        <Alert variant="fail" data-testid="artifact-library-save-error">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>Couldn’t save</AlertTitle>
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      )}
      {conflict && (
        <StaleConflictBanner
          conflict={conflict}
          unsavedEdits={edits}
          saving={saving}
          onRetryReload={() => void loadLatest(conflict.baseRevision)}
          onSaveOverLatest={() => {
            if (conflict.latestDraft) void save(conflict.latestDraft.revision);
          }}
          onDiscardAndLoadLatest={discard}
        />
      )}
    </div>
  );
}

function DraftBody({
  editor,
  source,
  draft,
  view,
  run,
}: Pick<Props, 'source' | 'draft'> & { editor: DraftEditor; view: DraftViewName; run?: PageRun }) {
  const { file, decoded, edits, change } = editor;
  if (view === 'changes') return <DraftChanges source={source} draft={draft} />;
  if (!file || !decoded) return <p className="p-4 text-sm text-muted-foreground">This draft has no files.</p>;
  if (view === 'edit')
    return (
      <EditorPanel
        path={file.path}
        decoded={decoded}
        value={edits[file.path] ?? decoded.text ?? ''}
        onChange={change}
      />
    );
  return <DraftPreview bundle={draft} file={file} decoded={decoded} editedText={edits[file.path]} run={run} />;
}

function useDraftRun({ source, draft }: Props, editor: DraftEditor) {
  const { previews } = source;
  const running = useInteractive({
    version: `${draft.id}@${draft.revision}`,
    file: editor.decoded,
    runnable: !!previews,
    unsaved: editor.dirty,
  });
  const run = useMemo<PageRun | undefined>(
    () => previews && { previews, target: { kind: 'draft', id: draft.id, version: draft.revision } },
    [previews, draft.id, draft.revision],
  );
  return { ...running, run: running.interactive ? run : undefined };
}

/** The draft's published version, while its team's page can be opened from here. */
function sharedBase({ draft, access, onVersion }: Props) {
  const { base } = draft;
  return base && access && available(draft, access) && onVersion ? { base, access, onVersion } : null;
}

function useOpenComments(props: Props) {
  const shared = sharedBase(props);
  const api = shared?.access.api;
  const { artifactId, version } = shared?.base ?? {};
  const load = useCallback(
    async () => (api && artifactId && version ? (await api.version({ artifactId, version })).comments : []),
    [api, artifactId, version],
  );
  return useRead(load).value?.filter((comment) => !comment.resolvedAt).length;
}

function draftNavigation(
  props: Props,
  comments: number | undefined,
  comparable: boolean,
  setView: (view: DraftViewName) => void,
) {
  const views = comparable ? [...VIEWS, CHANGES] : [...VIEWS];
  const shared = sharedBase(props);
  const go = (view: 'comments' | 'history') => {
    if (shared) shared.onVersion(shared.base.artifactId, shared.base.version, view);
  };
  return {
    views: shared
      ? [...views, { value: 'comments' as const, label: 'Comments', icon: MessageSquare, count: comments }]
      : views,
    onView: (next: DraftViewName | 'comments') => (next === 'comments' ? go('comments') : setView(next)),
    versionMenu: shared && (
      <VersionMenu
        api={shared.access.api}
        id={shared.base.artifactId}
        members={props.members}
        draft="Your draft"
        updatedAt={props.draft.updatedAt}
        open={(version) => shared.onVersion(shared.base.artifactId, version)}
        compare={() => go('history')}
      />
    ),
  };
}

const openFile = (draft: Props['draft'], file: DecodedDraftFile, edits: DraftEditor['edits']) => ({
  title: draft.title,
  bundle: draft,
  file,
  edited: edits[file.path],
});

export function DraftEditorView(props: Props) {
  const leave = useLeavePage();
  const { source, draft, access, onReload, onBack, onClose } = props;
  const [choice, setView] = useState<DraftViewName>(props.initialView);
  const comparable = !!draft.agentChange && !props.newer;
  if (choice === 'changes' && !draft.agentChange) setView('preview');
  const view = choice === 'changes' && !comparable ? 'preview' : choice;
  const editor = useDraftEditor({
    source,
    draft,
    initialEdits: props.initialEdits,
    onEditsChange: props.onEditsChange,
    onSaved: props.onUpdated,
  });
  const running = useDraftRun(props, editor);
  const comments = useOpenComments(props);
  const [preview, restart] = useState(0);
  function reload() {
    leave(() => {
      if (view === 'preview' && running.run) restart((n) => n + 1);
      onReload();
    });
  }
  return (
    <>
      <ArtifactBar
        title={draft.title}
        isPrivate
        files={draft.files.map((f) => f.path)}
        path={view === 'changes' ? undefined : editor.file?.path}
        changed={Object.keys(editor.edits)}
        onPath={editor.setPath}
        {...draftNavigation(props, comments, comparable, (next) => leave(() => setView(next)))}
        view={view}
        onReload={editor.dirty ? undefined : reload}
        onBack={onBack}
        onClose={onClose}
      >
        {view === 'preview' && <InteractiveToggle {...running} />}
        {(view === 'edit' || editor.dirty) && <SaveActions editor={editor} />}
        {access && available(draft, access) ? (
          <PublishDraft
            access={access}
            source={source}
            draft={draft}
            disabled={editor.dirty}
            block={props.publishBlock}
            onUpdate={props.onUpdated}
            onPublished={props.onPublished}
          />
        ) : (
          <PublishButton disabled hint={props.publishBlock ?? PROJECT_AWAY} />
        )}
        <DraftMenu
          source={source}
          draft={draft}
          onDiscarded={props.onDiscarded}
          file={editor.decoded ? openFile(draft, editor.decoded, editor.edits) : undefined}
        />
      </ArtifactBar>
      <AgentChangeNotice
        source={source}
        draft={draft}
        newer={props.newer}
        dirty={editor.dirty}
        comparing={view === 'changes'}
        onCompare={() => leave(() => setView('changes'))}
        onDecided={props.onUpdated}
        onStale={props.onRefresh}
      />
      <EditorProblems editor={editor} />
      <DraftBody key={preview} editor={editor} source={source} draft={draft} view={view} run={running.run} />
    </>
  );
}
