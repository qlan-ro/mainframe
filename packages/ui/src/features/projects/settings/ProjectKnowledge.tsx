import { useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { create } from 'zustand';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rememberKnowledge, type useProjectKnowledge } from '../../cloud/project-knowledge';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { useFollowsShared } from '../shared-copy';
import { KNOWLEDGE_LIMIT, readLocalKnowledge, removeLocalKnowledge, saveKnowledge } from '../knowledge-command';
import { saveLocal } from '../knowledge-command';
import { InlineEdit } from './InlineEdit';
import { ConfirmDialog } from './ConfirmDialog';
import { Failure } from './Failure';

class NoteConflict extends Error {
  constructor(readonly previous: string) {
    super(`This note changed to “${previous}”. Save again to replace it.`);
  }
}

interface Note {
  id: string;
  text: string;
  /** Members remove their own notes. The owner removes any. */
  mine: boolean;
  /** Kept on this Mac, in a project whose other notes everyone reads. */
  own?: boolean;
}

interface Props {
  projectId: string;
  access: ReturnType<typeof useProjectKnowledge>;
}

function useNotes({ projectId, access }: Props) {
  const [local, setLocal] = useState(() => readLocalKnowledge(projectId));
  const { project, value } = access ?? {};
  const shared = value?.entries.map((entry) => ({
    id: entry.id,
    text: entry.text,
    mine: project?.role === 'owner' || entry.authorId === project?.membershipId,
  }));
  async function add(text: string) {
    await saveKnowledge(projectId, text);
    setLocal(readLocalKnowledge(projectId));
  }
  async function update(note: Note, text: string) {
    if (access && !note.own) {
      const api = createCloudKnowledgeApi(access.account.transport, access.project.id);
      try {
        rememberKnowledge(access, await api.update(note.id, note.text, text));
      } catch (error) {
        if (!(error instanceof CloudError && error.code === 'stale_entry')) throw error;
        const latest = await api.get();
        rememberKnowledge(access, latest);
        const saved = latest.entries.find((entry) => entry.id === note.id);
        if (!saved) throw error;
        throw new NoteConflict(saved.text);
      }
      return;
    }
    saveLocal(projectId, text, note.text);
    setLocal(readLocalKnowledge(projectId));
  }
  async function remove(note: Note) {
    if (access && !note.own) {
      const api = createCloudKnowledgeApi(access.account.transport, access.project.id);
      rememberKnowledge(access, await api.remove(note.id));
      return;
    }
    removeLocalKnowledge(projectId, note.text);
    setLocal(readLocalKnowledge(projectId));
  }
  const notes: Note[] | undefined = access ? shared : local.map((text) => ({ id: text, text, mine: true }));
  const own: Note[] = access ? local.map((text) => ({ id: `own:${text}`, text, mine: true, own: true })) : [];
  return { notes, own, add, update, remove };
}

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
          onChange={(event) => setText(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy || !text.trim()}
          data-testid="project-knowledge-add"
        >
          Add note
        </Button>
      </div>
      <Failure>{error}</Failure>
    </form>
  );
}

type NotesProps = { notes: Note[]; ask: (note: Note) => void; update: (note: Note, text: string) => Promise<void> };
function NoteList({ label, notes, ask, update }: NotesProps & { label: string }) {
  const [editing, edit] = useState<Note>();

  if (!notes.length) return <p className="text-sm text-muted-foreground">No notes yet.</p>;
  return (
    <ul aria-label={label} className="divide-y divide-border">
      {notes.map((note) => (
        <li key={note.id} className="group/row flex items-start justify-between gap-4 py-2">
          {!note.mine ? (
            <span className="wrap-anywhere text-body">{note.text}</span>
          ) : editing?.id === note.id ? (
            <InlineEdit
              label="Edit note"
              testId={'project-note-' + note.id}
              value={editing.text}
              limit={KNOWLEDGE_LIMIT}
              close={() => edit(undefined)}
              save={async (text) => {
                try {
                  await update(editing, text);
                } catch (error) {
                  if (error instanceof NoteConflict) edit({ ...editing, text: error.previous });
                  throw error;
                }
              }}
            />
          ) : (
            <button
              className="min-w-0 flex-1 rounded-md py-1 text-left text-body wrap-anywhere hover:bg-sidebar-accent focus-visible:focus-line-inset"
              data-testid={'project-note-edit-' + note.id}
              onClick={() => edit(note)}
            >
              {note.text}
            </button>
          )}
          {note.mine && editing?.id !== note.id && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove note: ${note.text}`}
              data-testid={`project-knowledge-remove-${note.id}`}
              className="text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
              onClick={() => ask(note)}
            >
              <XIcon />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function OwnNotes({ notes, ask, update }: NotesProps) {
  if (!notes.length) return null;
  return (
    <div className="mt-3 grid gap-1" data-testid="project-knowledge-own">
      <p className="text-sm font-medium">Only you</p>
      <p className="text-xs text-muted-foreground">
        Your notes from before this project was shared. Only your own bots read them.
      </p>
      <NoteList label="Your own notes" notes={notes} ask={ask} update={update} />
    </div>
  );
}

export function ProjectKnowledge(props: Props) {
  const { access } = props;
  const { notes, own, add, update, remove } = useNotes(props);
  const [removing, ask] = useState<Note>();
  const follows = useFollowsShared(props.projectId);
  const elsewhere = !access && getActiveDaemon().kind !== 'local';
  return (
    <SettingsSection
      title="Project knowledge"
      testId="project-knowledge"
      description={
        access || follows
          ? 'Everyone in the project can read these. Bots and sessions use them.'
          : 'Bots and your own sessions read these notes on this Mac.'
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
          <NoteList label="Project knowledge" notes={notes} ask={ask} update={update} />
          <AddNote projectId={props.projectId} add={add} />
          <p className="text-meta text-muted-foreground">Or start a message with “Save to project knowledge:”.</p>
          <OwnNotes notes={own} ask={ask} update={update} />
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {access?.failed ? 'Couldn’t load the notes. They’ll appear when the project reconnects.' : 'Loading notes…'}
        </p>
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this note?"
          action="Remove"
          testId="project-knowledge-confirm"
          confirm={() => remove(removing)}
          close={() => ask(undefined)}
        >
          “{removing.text}” Bots stop using it from their next turn.
        </ConfirmDialog>
      )}
    </SettingsSection>
  );
}
