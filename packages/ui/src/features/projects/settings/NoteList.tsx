import { useRef } from 'react';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { KNOWLEDGE_LIMIT } from '../knowledge-command';
import { InlineEdit } from './InlineEdit';
import type { NoteEdit } from './use-note-edit';
import type { Note } from './use-notes';

interface Props {
  label: string;
  notes: Note[];
  edit: NoteEdit;
  ask: (note: Note, anchor: HTMLElement) => void;
}

/** Puts the focus back on a note when its field closes, unless the person moved on. */
function useReturnFocus() {
  const closed = useRef<number>(undefined);
  return {
    closing: (index?: number) => (closed.current = index),
    button: (index: number) => (button: HTMLButtonElement | null) => {
      if (!button || closed.current !== index) return;
      closed.current = undefined;
      if (document.activeElement === document.body) button.focus();
    },
  };
}

type RowProps = Omit<Props, 'label' | 'notes'> & {
  note: Note;
  index: number;
  focus: ReturnType<typeof useReturnFocus>;
};

function NoteField({ note, index, edit, focus }: Omit<RowProps, 'ask'>) {
  const { text, base } = edit.draft!;
  async function save(typed: string) {
    focus.closing(index);
    try {
      await edit.save(note, typed);
    } catch (error) {
      focus.closing();
      throw error;
    }
  }
  return (
    <InlineEdit
      label="Edit note"
      testId={'project-note-' + note.id}
      value={base}
      text={text}
      limit={KNOWLEDGE_LIMIT}
      opened
      autoFocus={edit.clicked === note.id}
      change={edit.change}
      cancel={() => {
        focus.closing(index);
        edit.cancel();
      }}
      save={save}
    />
  );
}

function NoteRow(props: RowProps) {
  const { note, index, edit, focus, ask } = props;
  if (!note.mine) return <span className="wrap-anywhere text-body">{note.text}</span>;
  if (edit.draft?.noteId === note.id) return <NoteField {...props} />;
  return (
    <>
      <button
        ref={focus.button(index)}
        className="min-w-0 flex-1 text-left text-body wrap-anywhere outline-none after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-md focus-visible:after:focus-line-inset"
        data-testid={'project-note-edit-' + note.id}
        onClick={() => void edit.open(note)}
      >
        {note.text}
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove note: ${note.text}`}
        data-testid={`project-knowledge-remove-${note.id}`}
        className="relative z-1 -my-0.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
        onClick={(event) => ask(note, event.currentTarget)}
      >
        <XIcon />
      </Button>
    </>
  );
}

const ROW_HOVER =
  'relative isolate before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md hover:before:bg-sidebar-accent';

export function NoteList({ label, notes, edit, ask }: Props) {
  const focus = useReturnFocus();
  if (!notes.length) return null;
  return (
    <ul aria-label={label} className="divide-y divide-border">
      {notes.map((note, index) => (
        <li
          key={note.id}
          className={cn(
            'group/row flex items-start justify-between gap-4 py-2',
            note.mine && edit.draft?.noteId !== note.id && ROW_HOVER,
          )}
        >
          <NoteRow note={note} index={index} edit={edit} focus={focus} ask={ask} />
        </li>
      ))}
    </ul>
  );
}

/** What is typed over a note that is gone, so the text isn’t lost with it. */
export function LostNote({
  notes,
  edit,
  add,
}: {
  notes: Note[];
  edit: NoteEdit;
  add: (noteId: string | undefined, text: string) => Promise<void>;
}) {
  const { draft } = edit;
  if (!draft || draft.text === draft.base) return null;
  const typed = draft.text.trim();
  if (notes.some((note) => (note.mine && note.id === draft.noteId) || note.text === typed)) return null;
  return (
    <div className="grid gap-2">
      <p className="text-sm text-muted-foreground">
        The note you were editing was removed or changed. Save adds your text as a new note.
      </p>
      <InlineEdit
        label="Your unsaved note"
        testId="project-note-lost"
        value={draft.base}
        text={draft.text}
        limit={KNOWLEDGE_LIMIT}
        opened
        change={edit.change}
        cancel={edit.cancel}
        save={(text) => edit.restore(() => add(draft.noteId, text))}
      />
    </div>
  );
}
