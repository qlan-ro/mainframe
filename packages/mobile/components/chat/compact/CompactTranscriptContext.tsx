import { createContext, useContext } from 'react';
import type { TurnPresentation } from '../../../lib/compact/turn-types';

/** What the Compact transcript's rows read: the model, which provider turns are open, and the chat's scope. */
export interface CompactTranscriptValue {
  model: TurnPresentation;
  isOpen: (turnKey: string) => boolean;
  toggleTurn: (turnKey: string) => void;
  chatId: string;
  pendingToolIds: ReadonlySet<string>;
  /** The chat is running a turn now. */
  running: boolean;
}

const Context = createContext<CompactTranscriptValue | null>(null);
export const CompactTranscriptProvider = Context.Provider;

export function useCompactTranscript(): CompactTranscriptValue {
  const value = useContext(Context);
  if (!value) throw new Error('Compact transcript scope is missing');
  return value;
}
