import { create } from 'zustand';

export interface TakenBack {
  chatId: string;
  messageId: string;
  content: string;
  attachmentIds?: string[];
}

/** The transcript's Take back, waiting for the message box of its chat, which is outside that page. */
export const useTakenBack = create<{ message: TakenBack | null }>(() => ({ message: null }));
