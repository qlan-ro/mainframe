import { useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { rememberKnowledge, type useProjectKnowledge } from '../../cloud/project-knowledge';
import { readLocalKnowledge, removeLocalKnowledge, saveKnowledge, saveLocal } from '../knowledge-command';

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
  const [local, setLocal] = useState(() => readLocalKnowledge(projectId));
  const { project, value } = access ?? {};
  const shared = value?.entries.map((entry) => ({
    id: entry.id,
    text: entry.text,
    mine: project?.role === 'owner' || entry.authorId === project?.membershipId,
  }));
  const reread = () => setLocal(readLocalKnowledge(projectId));
  async function add(text: string) {
    await saveKnowledge(projectId, text);
    reread();
  }
  /** Adds the text of a note that is gone, among the notes it was in. */
  async function restore(noteId: string | undefined, text: string) {
    if (!isOwn(noteId)) return add(text);
    saveLocal(projectId, text);
    reread();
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
    reread();
  }
  async function remove(note: Note) {
    if (access && !note.own) {
      const api = createCloudKnowledgeApi(access.account.transport, access.project.id);
      rememberKnowledge(access, await api.remove(note.id));
      return;
    }
    try {
      removeLocalKnowledge(projectId, note.text);
    } finally {
      reread();
    }
  }
  const mine: Note[] = local.map((text) => ({ id: ownId(text), text, mine: true, own: true }));
  const notes: Note[] | undefined = access ? shared : mine;
  return { notes, own: access ? mine : [], add, update, remove, restore };
}
