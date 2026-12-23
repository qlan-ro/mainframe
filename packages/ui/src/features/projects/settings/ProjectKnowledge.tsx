import { useRef, useState } from 'react';
import { XIcon } from 'lucide-react';
import { create } from 'zustand';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rememberKnowledge, type useProjectKnowledge } from '../../cloud/project-knowledge';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { useFollowsShared } from '../shared-copy';
import { KNOWLEDGE_LIMIT, readLocalKnowledge, removeLocalKnowledge, saveKnowledge } from '../knowledge-command';
import { ConfirmDialog } from './ConfirmDialog';
import { Failure } from './Failure';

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
  return { notes, own, add, remove };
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
      setText('');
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

function NoteList({ label, notes, ask }: { label: string; notes: Note[]; ask: (note: Note) => void }) {
  if (!notes.length) return <p className="text-sm text-muted-foreground">No notes yet.</p>;
  return (
    <ul aria-label={label} className="divide-y divide-border">
      {notes.map((note) => (
        <li key={note.id} className="group/row flex items-start justify-between gap-4 py-2">
          <span className="min-w-0 py-0.5 text-sm break-words">{note.text}</span>
          {note.mine && (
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

function OwnNotes({ notes, ask }: { notes: Note[]; ask: (note: Note) => void }) {
  if (!notes.length) return null;
  return (
    <div className="mt-3 grid gap-1" data-testid="project-knowledge-own">
      <p className="text-sm font-medium">Only you</p>
      <p className="text-xs text-muted-foreground">
        Your notes from before this project was shared. Only your own bots read them.
      </p>
      <NoteList label="Your own notes" notes={notes} ask={ask} />
    </div>
  );
}

export function ProjectKnowledge(props: Props) {
  const { access } = props;
  const { notes, own, add, remove } = useNotes(props);
  const [removing, ask] = useState<Note>();
  const follows = useFollowsShared(props.projectId);
  const elsewhere = !access && getActiveDaemon().kind !== 'local';
  return (
    <SettingsSection
      title="Project knowledge"
      testId="project-knowledge"
      description={
        <>
          Short facts every bot in this project knows.
          {(access || !follows) &&
            ` ${access ? 'Everyone here can read them' : 'Kept on this Mac'}. You can also start a chat message with “Save to project knowledge:”.`}
        </>
      }
    >
      {elsewhere ? (
        <p className="text-sm text-muted-foreground">
          {follows
            ? 'Bots here read the shared project’s notes.'
            : 'A private project keeps its notes on This Mac. Switch to This Mac to read or change them.'}
        </p>
      ) : notes ? (
        <>
          <NoteList label="Project knowledge" notes={notes} ask={ask} />
          <AddNote projectId={props.projectId} add={add} />
          <OwnNotes notes={own} ask={ask} />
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
