import { useMemo } from 'react';
import { useComposerDrafts } from '../store/composer-drafts';
import type { CopyState } from '../store/send-copies';

export interface UnsentMessage {
  text: string;
  pictures: number;
  /** It went out without an answer, so it may be in the chat already. */
  unsure: boolean;
}

/** The message that didn't go out from the chat kept under `draftKey`, unchanged since. */
export function unsentMessage({ drafts, sentAs, sending, copies }: CopyState, draftKey: string) {
  const [draft, sent] = [drafts[draftKey], sentAs[draftKey]];
  const message = ({ text, images }: NonNullable<typeof draft>, unsure: boolean): UnsentMessage => ({
    text,
    pictures: images.length,
    unsure,
  });
  if (draft && sent && !sending[draftKey]) return message(draft, sent.unsure === true);
  const held = Object.values(copies).find(
    (copy) => copy.draftKey === draftKey && (copy.state === 'refused' || copy.state === 'unknown'),
  );
  return held && message(held.draft, held.state === 'unknown');
}

export const unsentWord = ({ unsure }: UnsentMessage) => (unsure ? 'May have been sent' : 'Not sent');

/** What didn't go out to each chat of a worker, by chat. */
export function useUnsentMessages(serverId: string): ReadonlyMap<string, UnsentMessage> {
  // Compared as text: the store also changes with every letter written anywhere.
  const found = useComposerDrafts((state) => {
    const keys = [...Object.keys(state.sentAs), ...Object.values(state.copies).map(({ draftKey }) => draftKey)];
    return JSON.stringify(
      keys.flatMap((key) => {
        const [server, chatId, ...rest] = JSON.parse(key) as string[];
        const message = server === serverId && chatId && !rest.length ? unsentMessage(state, key) : undefined;
        return message ? [[chatId, message]] : [];
      }),
    );
  });
  return useMemo(() => new Map(JSON.parse(found) as [string, UnsentMessage][]), [found]);
}
