import { WholeDiff } from '../tools/bodies/WholeDiff';
import { patchText } from '../tools/bodies/DiffBody';
import { diffLines } from '../tools/bodies/diff-preview';
import { editName, editStats, type RequestedEdit } from './requested-edits';
import { visibleLine } from './visible-text';

const NO_FILES = 'The agent didn’t say which files.';
const EVERY_MATCH = 'Changes every match in this file.';

const changeText = (edit: RequestedEdit) =>
  (edit.everyMatch ? `${EVERY_MATCH}\n` : '') + (edit.raw ?? patchText(diffLines(edit.hunks)));

/** Everything the block below shows, as plain text. */
export function editsText(edits: readonly RequestedEdit[]): string {
  if (edits.length === 0) return NO_FILES;
  return edits.map((edit) => `${visibleLine(editName(edit, (path) => path))}\n${changeText(edit)}`).join('\n\n');
}

export function EditStats({ edits }: { edits: readonly RequestedEdit[] }) {
  const stats = editStats(edits);
  if (!stats || stats.added + stats.removed === 0) return null;
  return (
    <>
      {' '}
      <span data-testid="chat-permission-stats" className="ml-1 text-body font-medium whitespace-nowrap tabular-nums">
        <span className="text-success">+{stats.added}</span> <span className="text-red">−{stats.removed}</span>
      </span>
    </>
  );
}

function EditChange({ edit }: { edit: RequestedEdit }) {
  if (edit.raw !== undefined) {
    return (
      <pre
        dir="ltr"
        className="stored-order rounded-sm bg-code-surface p-3 font-mono text-small wrap-anywhere whitespace-pre-wrap"
      >
        {edit.raw}
      </pre>
    );
  }
  if (edit.hunks.length === 0) return <p className="text-meta text-muted-foreground">No lines change.</p>;
  return <WholeDiff hunks={edit.hunks} path={edit.path} testId="chat-permission-diff" />;
}

/** The change as the transcript draws one. Several files each get their name above it. */
export function RequestedEdits({
  edits,
  shorten,
}: {
  edits: readonly RequestedEdit[];
  shorten: (path: string) => string;
}) {
  if (edits.length === 0) return <p className="text-meta text-muted-foreground">{NO_FILES}</p>;
  return (
    <div data-testid="chat-permission-edits" className="flex flex-col gap-3">
      {edits.map((edit, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          {edits.length > 1 && (
            <h4 dir="ltr" className="stored-order text-body font-medium wrap-anywhere">
              {visibleLine(editName(edit, shorten))}
              <EditStats edits={[edit]} />
            </h4>
          )}
          {edit.everyMatch && <p className="text-meta text-muted-foreground">{EVERY_MATCH}</p>}
          <EditChange edit={edit} />
        </div>
      ))}
    </div>
  );
}
