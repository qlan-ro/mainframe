/** Everything a draft has besides its text and files. It lives in stores that a worker switch empties or that are keyed by an id of this run. */
import { chosenFileFor, useFileReferences, type ChosenFile } from '../../file-reference/file-reference-store';
import { rememberBot, takeBot, type RememberedBot } from '../bot-mention-memory';
import { boundOf, boundSummary, NOTHING_BOUND, putBound, takeBound, type BoundContent } from './bound-content';
import { draftItemsOf, isOwn, useDraftContent, type DraftItem } from './draft-content-store';

/** What belongs to where the draft would run. */
export interface LocalRest {
  readonly bound: BoundContent;
  readonly file?: ChosenFile;
  readonly bot?: RememberedBot;
}

export interface DraftRest extends LocalRest {
  /** Its quotes and the notes on its files. They go wherever the message goes. */
  readonly own?: readonly DraftItem[];
}

export const joinText = (...texts: string[]): string => texts.filter((text) => text !== '').join('\n\n');

export const proseOnly = (own: readonly DraftItem[] = []): DraftRest => ({ bound: NOTHING_BOUND, own });

export const itemsOf = ({ own = [], bound }: DraftRest = proseOnly()): readonly DraftItem[] => [...own, ...bound.items];

export function isEmptyRest(rest: DraftRest | undefined): boolean {
  return rest == null || (itemsOf(rest).length === 0 && boundSummary(rest.bound) === '' && rest.file == null);
}

/** What of it can go with the message to another chat, left where it is. */
export const restOf = (threadId: string): DraftRest => ({
  own: draftItemsOf(threadId).filter(isOwn),
  bound: boundOf(threadId),
  file: chosenFileFor(threadId),
});

/** Takes it out of the stores. */
export function takeRest(threadId: string): DraftRest {
  const rest: DraftRest = { ...restOf(threadId), bound: takeBound(threadId), bot: takeBot(threadId) };
  useDraftContent.getState().clear(threadId);
  useFileReferences.getState().clear(threadId);
  return rest;
}

/** Puts back what `restoreDraft` does not. */
export function putRest(threadId: string, { bound, file, bot }: DraftRest): void {
  putBound(threadId, bound);
  if (file && !chosenFileFor(threadId)) useFileReferences.getState().choose(threadId, file);
  if (bot) rememberBot(threadId, bot);
}

interface Prose {
  readonly text: string;
  readonly rest?: DraftRest;
}

/** One message out of two. */
export function joinProse(first: Prose, second: Prose): Prose {
  const text = joinText(first.text, second.text);
  if (!first.rest || !second.rest) return { text, rest: first.rest ?? second.rest };
  const own = [...(first.rest.own ?? []), ...(second.rest.own ?? [])];
  return { text, rest: { ...joinLocal(first.rest, second.rest), own } };
}

function joinLocal(first: LocalRest, second: LocalRest): LocalRest {
  return {
    bound: {
      pending: [...(first.bound.pending ?? []), ...(second.bound.pending ?? [])],
      items: [...first.bound.items, ...second.bound.items],
      references: { ...second.bound.references, ...first.bound.references },
    },
    file: first.file ?? second.file,
    bot: first.bot ?? second.bot,
  };
}
