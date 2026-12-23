/** An open private draft: its actions bar over the page or its text. */
import { useState } from 'react';
import { AlertCircleIcon, Eye, Pencil } from 'lucide-react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ArtifactBar } from './ArtifactBar';
import { available } from './availability';
import { EditorPanel } from './DraftParts';
import { DraftPreview } from './DraftPreview';
import type { DraftSource } from './draft-source';
import type { LibraryAccess } from './library-access';
import { PublishDraft } from './PublishDraft';
import { StaleConflictBanner } from './StaleConflictBanner';
import { type DraftEditor, type PendingEdits, useDraftEditor } from './use-draft-editor';
import { InteractiveToggle, useInteractive } from './use-interactive';

export type DraftViewName = 'preview' | 'edit';

const VIEWS = [
  { value: 'preview', label: 'Preview', icon: Eye },
  { value: 'edit', label: 'Edit', icon: Pencil },
] as const;

interface Props {
  source: DraftSource;
  draft: ArtifactDraft;
  access: LibraryAccess | null;
  initialEdits?: PendingEdits;
  initialView: DraftViewName;
  onEditsChange: (edits: PendingEdits | null) => void;
  onUpdated: (draft: ArtifactDraft) => void;
  onReload: () => void;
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
        disabled={!dirty || saving || conflict !== null}
        onClick={() => void save()}
      >
        {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}
      </Button>
    </>
  );
}

function EditorProblems({ editor }: { editor: DraftEditor }) {
  const { saveError, conflict, file, edits, saving, loadLatest, save, discard } = editor;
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
          activePath={file?.path ?? null}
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
  draft,
  view,
  interactive,
}: {
  editor: DraftEditor;
  draft: ArtifactDraft;
  view: DraftViewName;
  interactive: boolean;
}) {
  const { file, decoded, edits, change } = editor;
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
  return (
    <DraftPreview
      bundle={draft}
      file={file}
      decoded={decoded}
      editedText={edits[file.path]}
      interactive={interactive}
    />
  );
}

export function DraftEditorView({ source, draft, access, initialView, onReload, onBack, onClose, ...props }: Props) {
  const [view, setView] = useState<DraftViewName>(initialView);
  const editor = useDraftEditor({
    source,
    draft,
    initialEdits: props.initialEdits,
    onEditsChange: props.onEditsChange,
    onSaved: props.onUpdated,
  });
  const running = useInteractive(`${draft.id}@${draft.revision}`, editor.decoded);
  return (
    <>
      <ArtifactBar
        title={draft.title}
        isPrivate
        files={draft.files.map((f) => f.path)}
        path={editor.file?.path}
        changed={Object.keys(editor.edits)}
        onPath={editor.setPath}
        views={[...VIEWS]}
        view={view}
        onView={setView}
        onReload={editor.dirty ? undefined : onReload}
        onBack={onBack}
        onClose={onClose}
      >
        {view === 'preview' && <InteractiveToggle {...running} />}
        {(view === 'edit' || editor.dirty) && <SaveActions editor={editor} />}
        {access && available(draft, access) && (
          <PublishDraft
            access={access}
            source={source}
            draft={draft}
            disabled={editor.dirty}
            onUpdate={props.onUpdated}
          />
        )}
      </ArtifactBar>
      <EditorProblems editor={editor} />
      <DraftBody editor={editor} draft={draft} view={view} interactive={running.interactive} />
    </>
  );
}
