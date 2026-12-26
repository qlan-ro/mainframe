/** Takes every unsent message of the active worker, before a switch empties its composers and their stores. */
import { fileOf } from '../composer/attachment-adapter';
import { joinText, putRest, takeRest, type DraftRest } from '../composer/draft-content/draft-rest';
import { NOTHING_BOUND } from '../composer/draft-content/bound-content';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { useComposerSegments } from '../composer/segments/segment-store';
import { writtenNow, type Written } from '../outbox/open-composers';
import { addAttachments, restoreDraft, type DraftComposer } from '../outbox/restore-draft';
import { isDraftSessionId } from '@/store/layout-persist';
import { isEmptyDraft, joinDrafts, stashedChats, takeStash, type DraftStash } from './draft-stash';

export const stashOf = ({ text, attachments }: Written): DraftStash => ({
  text,
  attachments: attachments.map(fileOf).filter((file): file is File => file != null),
});

/** The whole message of one thread, out of the places it can be in. */
export const wholeDraft = (rest: DraftRest, stashed: DraftStash | undefined, composers: Written[]): DraftStash =>
  [...(stashed ? [stashed] : []), ...composers.map(stashOf)].reduce<DraftStash>(joinDrafts, {
    text: '',
    attachments: [],
    rest,
  });

/** By thread. A message whose session was never opened since the last switch is waiting already, and stays. */
export function takeDrafts(onScreen: string | undefined): Map<string, DraftStash> {
  const composers = writtenNow();
  const ids = new Set([
    ...composers.map(({ threadId }) => threadId),
    ...stashedChats(),
    // Quotes and notes outlive a session's composer; a new session's are only as old as its composer.
    ...[useComposerSegments, useDraftContent]
      .flatMap((store) => Object.keys(store.getState().byThread))
      .filter((id) => !isDraftSessionId(id)),
    ...(onScreen ? [onScreen] : []),
  ]);
  const drafts = new Map<string, DraftStash>();
  for (const id of ids) {
    const own = composers.filter(({ threadId }) => threadId === id);
    const draft = wholeDraft(takeRest(id), takeStash(id), own);
    if (!isEmptyDraft(draft)) drafts.set(id, draft);
  }
  return drafts;
}

/** Puts a stashed message into a composer, with what was typed there before it arrived. */
export function putDraft(threadId: string, composer: DraftComposer, { text, attachments, rest }: DraftStash): void {
  if (rest) {
    const { items, references } = rest.bound;
    restoreDraft(threadId, composer, { text, composition: rest.composition, items, references, attachments: [] });
    putRest(threadId, { ...rest, bound: NOTHING_BOUND });
  } else composer.setText(joinText(composer.getState().text, text));
  addAttachments(composer, attachments);
}
