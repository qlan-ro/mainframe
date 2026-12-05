import { create } from 'zustand';

export interface PendingImage {
  mediaType: string;
  data: string;
}

/** A message the user just sent that the daemon has not echoed back yet. */
export interface PendingSend {
  id: string;
  text: string;
  images: PendingImage[];
  timestamp: string;
  sentWhileRunning?: boolean;
  /** User-message ids already on screen when it was sent; an echo is never one of these. */
  baselineIds: string[];
}

interface PendingSendsState {
  byChat: Map<string, PendingSend[]>;
  add: (chatId: string, send: PendingSend) => void;
  remove: (chatId: string, ids: readonly string[]) => void;
}

export const usePendingSendsStore = create<PendingSendsState>((set) => ({
  byChat: new Map(),

  add: (chatId, send) =>
    set((s) => ({ byChat: new Map(s.byChat).set(chatId, [...(s.byChat.get(chatId) ?? []), send]) })),

  remove: (chatId, ids) =>
    set((s) => {
      const current = s.byChat.get(chatId);
      if (!current || !current.some((p) => ids.includes(p.id))) return s;
      const next = new Map(s.byChat);
      const kept = current.filter((p) => !ids.includes(p.id));
      if (kept.length === 0) next.delete(chatId);
      else next.set(chatId, kept);
      return { byChat: next };
    }),
}));
