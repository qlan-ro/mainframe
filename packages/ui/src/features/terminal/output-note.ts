import type { Picked } from '@/features/chat/composer/draft-content/PickedNote';

type Open = (picked: Omit<Picked, 'at'>) => void;
const terminals = new Map<string, Open>();

/** The drawn terminal shows the box. The Comment button that asks for it stands outside. */
export function onOutputNote(terminalId: string, open: Open): () => void {
  terminals.set(terminalId, open);
  return () => {
    if (terminals.get(terminalId) === open) terminals.delete(terminalId);
  };
}

/** Opens the box for a note on the terminal's selected text. */
export const openOutputNote = (terminalId: string, picked: Omit<Picked, 'at'>): void =>
  terminals.get(terminalId)?.(picked);
