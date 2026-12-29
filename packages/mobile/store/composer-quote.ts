import { create } from 'zustand';

interface ComposerQuoteState {
  /** Text pending as a quote on the next send, or null when nothing is quoted. */
  quote: string | null;
  /** Counts the quotes the person asked for, not one put back after an edit. */
  asked: number;
  setQuote: (text: string) => void;
  clearQuote: () => void;
}

/**
 * Quoting starts in the select-text modal and lands in the composer, which are
 * siblings on the chat screen — so the pending quote lives outside both.
 */
export const useComposerQuoteStore = create<ComposerQuoteState>((set) => ({
  quote: null,
  asked: 0,
  setQuote: (text) => set({ quote: text }),
  clearQuote: () => set({ quote: null }),
}));

export function setComposerQuote(text: string): void {
  useComposerQuoteStore.setState(({ asked }) => ({ quote: text, asked: asked + 1 }));
}
