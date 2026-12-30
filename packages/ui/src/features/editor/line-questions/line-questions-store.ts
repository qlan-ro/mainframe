import { create } from 'zustand';

/** A question on some lines, and where its answer comes from. */
export interface LineQuestion {
  id: string;
  text: string;
  sideChatId?: string;
  /** What was sent, under the key that keeps a second try from asking twice. */
  prompt?: { text: string; key: string };
  /** The question in the side chat's transcript, once it is in there. */
  messageId?: string;
  /** Why it wasn't asked. */
  error?: string;
}

interface LineQuestionsState {
  /** By the comment they were written in. */
  byNote: Readonly<Record<string, readonly LineQuestion[]>>;
  put: (noteId: string, question: LineQuestion) => void;
  remove: (noteId: string) => void;
}

export const useLineQuestionsStore = create<LineQuestionsState>((set) => ({
  byNote: {},
  put: (noteId, question) =>
    set(({ byNote }) => {
      const asked = byNote[noteId] ?? [];
      const known = asked.some(({ id }) => id === question.id);
      const next = known ? asked.map((old) => (old.id === question.id ? question : old)) : [...asked, question];
      return { byNote: { ...byNote, [noteId]: next } };
    }),
  remove: (noteId) =>
    set(({ byNote }) => ({ byNote: Object.fromEntries(Object.entries(byNote).filter(([id]) => id !== noteId)) })),
}));

const NONE: readonly LineQuestion[] = [];
export const useLineQuestions = (noteId: string) => useLineQuestionsStore((s) => s.byNote[noteId] ?? NONE);
export const hasQuestions = (noteId: string) => !!useLineQuestionsStore.getState().byNote[noteId]?.length;
