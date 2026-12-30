import { useMemo, useSyncExternalStore } from 'react';
import { errorMessage } from '@/lib/error-message';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { rememberKnowledge, type useProjectKnowledge } from '../../cloud/project-knowledge';
import { mfToast } from '@/lib/toast';
import { deleteWithUndo, showUndo } from '../../undo-delete/delete-with-undo';
import { CLOUD, useIsDeleted } from '../../undo-delete/pending';
import {
  onNotesChanged,
  parseNotes,
  removeLocalKnowledge,
  saveKnowledge,
  saveLocal,
  storedNotes,
} from '../knowledge-command';

export class NoteConflict extends Error {
  constructor(readonly previous: string) {
    super(`This note changed to “${previous}”. Save again to replace it.`);
  }
}

export interface Note {
  id: string;
  text: string;
  /** Members remove their own notes. The owner removes any. */
  mine: boolean;
  /** Kept on this Mac. */
  own?: boolean;
}

export interface NotesProps {
  projectId: string;
  access: ReturnType<typeof useProjectKnowledge>;
}

/** One id before and after the project is shared, so an edit under way never moves to the shared notes. */
const ownId = (text: string) => 'own:' + text;
const isOwn = (id?: string) => !!id?.startsWith('own:');

export function useNotes({ projectId, access }: NotesProps) {
  const stored = useSyncExternalStore(onNotesChanged, () => storedNotes(projectId));
  const local = useMemo(() => parseNotes(stored), [stored]);
  const { project, value } = access ?? {};
  const removed = useIsDeleted('note');
  const shared = value?.entries
    .filter((entry) => !removed(CLOUD, entry.id))
    .map((entry) => ({
      id: entry.id,
      text: entry.text,
      mine: project?.role === 'owner' || entry.authorId === project?.membershipId,
    }));
  async function add(text: string) {
    await saveKnowledge(projectId, text);
  }
  /** Adds the text of a note that is gone, among the notes it was in. */
  async function restore(noteId: string | undefined, text: string) {
    if (!isOwn(noteId)) return add(text);
    saveLocal(projectId, text);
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
  }
  function remove(note: Note) {
    const notice = { verb: 'Removed', title: note.text } as const;
    if (access && !note.own) {
      const { id: scope, membershipId: member } = access.project;
      deleteWithUndo({ ...notice, kind: 'note', worker: CLOUD, scope, key: note.id, member });
      return;
    }
    try {
      showUndo(notice, removeLocalKnowledge(projectId, note.text));
    } catch (error) {
      mfToast.error('Couldn’t remove the note', { description: errorMessage(error) });
    }
  }
  const mine: Note[] = local.map((text) => ({ id: ownId(text), text, mine: true, own: true }));
  const notes: Note[] | undefined = access ? shared : mine;
  return { notes, own: access ? mine : [], add, update, remove, restore };
}
