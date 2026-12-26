import { useRef, useState } from 'react';
import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { useFollowsShared } from '../shared-copy';
import { KNOWLEDGE_LIMIT } from '../knowledge-command';
import { requestConfirm } from '@/lib/confirm-bridge';
import { FieldMessage } from '@/components/ui/field-feedback';
import { CloudState } from './CloudState';
import { fullText } from './InlineEdit';
import { LostNote, NoteList } from './NoteList';
import { useNoteEdit, type NoteEdit } from './use-note-edit';
import { useNotes, type Note, type NotesProps } from './use-notes';

/** Notes being written, by project. Kept in memory, so an outage or leaving the page loses nothing. */
const useUnsentNotes = create<Record<string, string | undefined>>(() => ({}));

function AddNote({ projectId, add }: { projectId: string; add: (text: string) => Promise<void> }) {
  const text = useUnsentNotes((s) => s[projectId]) ?? '';
  const setText = (next: string) => useUnsentNotes.setState({ [projectId]: next || undefined });
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  async function submit() {
    if (!text.trim() || busy) return;
    field.current?.focus();
    setBusy(true);
    setError('');
    try {
      await add(text.trim());
      if (useUnsentNotes.getState()[projectId] === text) setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t add this note.');
    }
    setBusy(false);
  }
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex gap-2">
        <Input
          ref={field}
          aria-label="New note"
          data-testid="project-knowledge-input"
          className="h-8 focus-visible:focus-line-inset"
          placeholder="Add a note, such as “The launch date is 14 March”"
          maxLength={KNOWLEDGE_LIMIT}
          readOnly={busy}
          value={text}
          onChange={(event) => {
            setError('');
            setText(event.target.value);
          }}
        />
        <Button
          type="submit"
          variant="outline"
          busy={busy}
          disabledReason={text.trim() ? undefined : 'Write a note first'}
          data-testid="project-knowledge-add"
        >
          Add note
        </Button>
      </div>
      <FieldMessage help={text.length >= KNOWLEDGE_LIMIT ? fullText(KNOWLEDGE_LIMIT) : undefined} error={error} />
    </form>
  );
}

function OwnNotes({
  notes,
  edit,
  ask,
}: {
  notes: Note[];
  edit: NoteEdit;
  ask: (note: Note, anchor: HTMLElement) => void;
}) {
  if (!notes.length) return null;
  return (
    <div className="mt-3 grid gap-1" data-testid="project-knowledge-own">
      <p className="text-sm font-medium">Only you</p>
      <p className="text-xs text-muted-foreground">
        Your notes from before this project was shared. Only your own bots read them.
      </p>
      <NoteList label="Your own notes" notes={notes} ask={ask} edit={edit} />
    </div>
  );
}

export function ProjectKnowledge(props: NotesProps) {
  const { access } = props;
  const { notes, own, add, update, remove, restore } = useNotes(props);
  const edit = useNoteEdit(props.projectId, update);
  const ask = (note: Note, anchor: HTMLElement) =>
    void requestConfirm({
      anchor,
      worker: note.own ? getActiveDaemon().id : null,
      title: 'Remove note?',
      name: note.text,
      body: 'Bots stop using it from their next turn.',
      action: () => remove(note),
      confirmLabel: 'Remove note',
      pendingLabel: 'Removing…',
      destructive: true,
      testid: 'project-knowledge-confirm',
    });
  const follows = useFollowsShared(props.projectId);
  const elsewhere = !access && getActiveDaemon().kind !== 'local';
  return (
    <SettingsSection
      title="Project knowledge"
      testId="project-knowledge"
      description={
        access || follows
          ? 'Everyone in the project can read these. Bots and sessions use them.'
          : 'Short facts that bots and your own sessions know. Kept on this Mac.'
      }
    >
      {elsewhere ? (
        <p className="text-sm text-muted-foreground">
          {follows
            ? 'Bots here read the shared project’s notes.'
            : 'A private project keeps its notes on this Mac. Switch to this Mac to read or change them.'}
        </p>
      ) : notes ? (
        <>
          <NoteList label="Project knowledge" notes={notes} ask={ask} edit={edit} />
          <LostNote notes={[...notes, ...own]} edit={edit} add={restore} />
          <AddNote projectId={props.projectId} add={add} />
          <p className="text-meta text-muted-foreground">Or start a chat message with “Save to project knowledge:”.</p>
          <OwnNotes notes={own} ask={ask} edit={edit} />
        </>
      ) : (
        <CloudState failed={access?.failed} what="the notes" testId="project-knowledge-load-retry" />
      )}
    </SettingsSection>
  );
}
