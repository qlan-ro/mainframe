import { useContext, createContext } from 'react';
import { useAddQuote } from '../composer/draft-content/use-add-to-draft';

export const TranscriptQuoteContext = createContext<((text: string) => void) | null>(null);

/** Quotes a whole message into the message box of the chat it is in, with where it is from. */
export function useQuoteMessage(): (quote: string, source?: string, markdown?: boolean) => void {
  const nativeQuote = useContext(TranscriptQuoteContext);
  const addQuote = useAddQuote();
  return nativeQuote ?? addQuote;
}
