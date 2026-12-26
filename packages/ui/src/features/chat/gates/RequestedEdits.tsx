import { WholeDiff } from '../tools/bodies/WholeDiff';
import { patchText } from '../tools/bodies/DiffBody';
import { diffLines } from '../tools/bodies/diff-preview';
import { editName, editStats, type RequestedEdit } from './requested-edits';
import { visibleLine } from './visible-text';

const NO_FILES = 'The agent didn’t say which files.';
const EVERY_MATCH = 'Changes every match in this file.';
// Claude writes and Codex adds a file over the one that is there, and neither says whether there is one.
const EMPTIES = 'Empties this file, or creates it empty if it doesn’t exist.';

/** What an edit with no lines to show does, by its verb. */
const WITHOUT_LINES: Record<string, string> = {
  Write: EMPTIES,
  Create: EMPTIES,
  Delete: 'Deletes this file.',
  Move: 'Moves this file. Its lines stay the same. Replaces a file already at the new path.',
};

/** What Codex overwrites without saying so, by its verb. */
const REPLACES: Record<string, string> = {
  Create: 'Replaces this file if it already exists.',
  Move: 'Replaces a file already at the new path.',
};

/** What the lines don't say. */
function editNote({ verb, raw, hunks, everyMatch }: RequestedEdit): string | undefined {
  if (raw === undefined && hunks.length === 0) return WITHOUT_LINES[verb] ?? 'No lines change.';
  return everyMatch ? EVERY_MATCH : REPLACES[verb];
}

const changeText = (edit: RequestedEdit) =>
  [editNote(edit), edit.raw ?? patchText(diffLines(edit.hunks))].filter(Boolean).join('\n');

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

function EditNote({ edit }: { edit: RequestedEdit }) {
  const note = editNote(edit);
  return note ? <p className="text-meta text-muted-foreground">{note}</p> : null;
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
  if (edit.hunks.length === 0) return null;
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
          <EditNote edit={edit} />
          <EditChange edit={edit} />
        </div>
      ))}
    </div>
  );
}
