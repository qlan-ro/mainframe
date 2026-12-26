/** Everything a draft has besides its text and files. It lives in stores that a worker switch empties or that are keyed by an id of this run. */
import { chosenFileFor, useFileReferences, type ChosenFile } from '../../file-reference/file-reference-store';
import { rememberBot, takeBot, type RememberedBot } from '../bot-mention-memory';
import type { Composition } from '../segments/segment-model';
import { useComposerSegments } from '../segments/segment-store';
import { asCommitted } from '../../outbox/restore-draft';
import { boundSummary, NOTHING_BOUND, putBound, takeBound, type BoundContent } from './bound-content';

/** What belongs to where the draft would run. */
export interface LocalRest {
  readonly bound: BoundContent;
  readonly file?: ChosenFile;
  readonly bot?: RememberedBot;
}

export interface DraftRest extends LocalRest {
  readonly composition?: Composition;
}

export const NOTHING_LOCAL: LocalRest = { bound: NOTHING_BOUND };

export const joinText = (...texts: string[]): string => texts.filter((text) => text !== '').join('\n\n');

export const proseOnly = (composition?: Composition): DraftRest => ({ ...NOTHING_LOCAL, composition });

const isQuoting = (composition?: Composition) =>
  composition != null && (composition.committed.length > 0 || composition.liveQuote != null);

export function isEmptyRest(rest: DraftRest | undefined): boolean {
  return rest == null || (!isQuoting(rest.composition) && boundSummary(rest.bound) === '' && rest.file == null);
}

/** Takes it out of the stores. Captures still waiting in the preview's list go with the thread on screen. */
export function takeRest(threadId: string, onScreen: boolean): DraftRest {
  const rest: DraftRest = {
    composition: useComposerSegments.getState().byThread[threadId],
    bound: takeBound(threadId, onScreen),
    file: chosenFileFor(threadId),
    bot: takeBot(threadId),
  };
  useComposerSegments.getState().clear(threadId);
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

/** One message out of two: the second one's quotes keep their place, so the first one is committed before them. */
export function joinProse(first: Prose, second: Prose): Prose {
  const { rest } = second;
  if (!first.rest || !rest) return { text: joinText(first.text, second.text), rest: first.rest ?? rest };
  const [before, after] = [first.rest.composition, rest.composition];
  if (!isQuoting(after))
    return { text: joinText(first.text, second.text), rest: { ...joinLocal(first.rest, rest), composition: before } };
  const committed = [...asCommitted(before ?? { committed: [], liveQuote: null }, first.text), ...after!.committed];
  return { text: second.text, rest: { ...joinLocal(first.rest, rest), composition: { ...after!, committed } } };
}

function joinLocal(first: LocalRest, second: LocalRest): LocalRest {
  return {
    bound: {
      items: [...first.bound.items, ...second.bound.items],
      references: { ...second.bound.references, ...first.bound.references },
      waiting: [...first.bound.waiting, ...second.bound.waiting],
    },
    file: first.file ?? second.file,
    bot: first.bot ?? second.bot,
  };
}
