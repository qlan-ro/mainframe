/** What an agent's change did to a draft, one file at a time, in the app's diff view. */
import { useCallback, useMemo, useState } from 'react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { inferLanguage } from '@/lib/editor/file-types';
import { CmDiffEditor } from '../editor/CmDiffEditor';
import { bundleChanges, type FileChange } from '../published-artifacts/bundle-changes';
import { ChangedFilePicker } from '../published-artifacts/ChangedFilePicker';
import { ReadState } from '../published-artifacts/Fields';
import { useRead } from '../published-artifacts/requests';
import { decodeDraftFile } from './draft-files';
import type { DraftSource } from './draft-source';

function textOf(path: string, content: string | undefined) {
  return content === undefined ? '' : decodeDraftFile(path, content).text;
}

function FileDiff({ change, editedSince }: { change: FileChange; editedSince: boolean }) {
  const { path, old, current, label } = change;
  const before = textOf(path, old);
  const after = textOf(path, current);
  if (before === null || after === null)
    return <p className="p-4 text-sm text-muted-foreground">Binary file {label.toLowerCase()}.</p>;
  return (
    <>
      <div className="grid shrink-0 grid-cols-2 border-b border-border text-meta text-muted-foreground">
        <span className="px-4 py-1">Before the agent’s change</span>
        <span className="px-4 py-1">{editedSince ? 'Now, with your later edit' : 'Now'}</span>
      </div>
      <div className="min-h-0 flex-1">
        <CmDiffEditor original={before} modified={after} language={inferLanguage(path)} path={path} readOnly />
      </div>
    </>
  );
}

export function DraftChanges({ source, draft }: { source: DraftSource; draft: ArtifactDraft }) {
  const [selected, setSelected] = useState('');
  const previous = useRead(useCallback(() => source.previous(draft.id), [source, draft.id]));
  const before = previous.value?.files;
  const changes = useMemo(() => before && bundleChanges(before, draft.files), [before, draft.files]);
  if (!changes)
    return (
      <div className="p-4">
        <ReadState {...previous} />
      </div>
    );
  const change = changes.find((item) => item.path === selected) ?? changes[0];
  if (!change) return <p className="p-4 text-sm text-muted-foreground">The file contents are identical.</p>;
  return (
    <div data-testid="artifact-draft-changes" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-2 text-sm">
        <ChangedFilePicker changes={changes} path={change.path} onPath={setSelected} />
      </div>
      <FileDiff
        key={`${change.path}@${draft.revision}`}
        change={change}
        editedSince={draft.agentChange?.editedSince === true}
      />
    </div>
  );
}
