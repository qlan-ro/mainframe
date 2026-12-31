/** Takes every unsent message of the active worker, before a switch empties its composers and their stores. */
import { usePendingNotesStore, threadsWithTypedNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { getDraftConfig, useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { useFileReferences } from '../file-reference/file-reference-store';
import { useSessionReferences } from '../composer/sessions/session-reference-store';
import { fileOf } from '../composer/attachment-adapter';
import { itemsOf, joinText, putRest, restOf, takeRest } from '../composer/draft-content/draft-rest';
import { NOTHING_BOUND } from '../composer/draft-content/bound-content';
import { settlePicks } from '../composer/draft-content/open-picks';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { writtenNow, type Written } from '../outbox/open-composers';
import { addAttachments, restoreDraft, type DraftComposer } from '../outbox/restore-draft';

import {
  composerOnly,
  isEmptyDraft,
  joinDrafts,
  peekStash,
  stashedChats,
  takeStash,
  type DraftStash,
} from './draft-stash';

export function stashOf({ text, attachments }: Written): DraftStash {
  const files = attachments.map(fileOf).filter((file): file is File => file != null);
  return { text, attachments: files, ...(files.length !== attachments.length && { incomplete: true }) };
}

const stores = () => [useDraftContent, useSessionReferences, useFileReferences];
export function subscribeDrafts(schedule: () => void) {
  const stops = [...stores(), usePendingNotesStore, useDraftConfigStore].map((store) => store.subscribe(schedule));
  return () => stops.forEach((stop) => stop());
}

export function writtenThreads(composers = writtenNow()) {
  return new Set([
    ...composers.map(({ threadId }) => threadId),
    ...stashedChats(),
    ...stores().flatMap((store) => Object.keys(store.getState().byThread)),
    ...threadsWithTypedNotes(),
    ...useDraftConfigStore.getState().drafts.keys(),
  ]);
}

export function readDraft(
  id: string,
  composers: Written[] = writtenNow().filter((c) => c.threadId === id),
  take = false,
): DraftStash {
  const rest = take ? takeRest(id) : restOf(id);
  const stashed = take ? takeStash(id) : peekStash(id);
  return [...(stashed ? [stashed] : []), ...composers.map(stashOf)].reduce<DraftStash>(joinDrafts, {
    text: '',
    attachments: [],
    rest,
    setup: getDraftConfig(id),
  });
}

/** Whether the message box has something to send, in `composers` or waiting for one. */
export function holdsDraft(id: string, composers: Written[]): boolean {
  const draft = composerOnly(readDraft(id, composers));
  // Deleting the last mention leaves its lookup entry behind.
  return !isEmptyDraft({
    ...draft,
    rest: draft.rest && { ...draft.rest, bound: { ...draft.rest.bound, references: {} } },
  });
}

/** False unless the thread's own composer is mounted to say so: elsewhere its message is on its way or on another worker. */
export function isBoxEmpty(id: string): boolean {
  const own = writtenNow().filter(({ threadId }) => threadId === id);
  return own.length > 0 && !holdsDraft(id, own);
}

export function takeDrafts(): Map<string, DraftStash> {
  settlePicks();
  const composers = writtenNow();
  const drafts = new Map<string, DraftStash>();
  for (const id of writtenThreads(composers)) {
    const draft = readDraft(
      id,
      composers.filter((c) => c.threadId === id),
      true,
    );
    if (!isEmptyDraft(draft)) drafts.set(id, draft);
  }
  return drafts;
}

/** Puts a stashed message into a composer, with what was typed there before it arrived. */
export function putDraft(threadId: string, composer: DraftComposer, { text, attachments, rest }: DraftStash): void {
  if (rest) {
    const { references } = rest.bound;
    restoreDraft(threadId, composer, { text, items: itemsOf(rest), references, attachments: [] });
    putRest(threadId, { ...rest, bound: { ...NOTHING_BOUND, pending: rest.bound.pending } });
  } else composer.setText(joinText(composer.getState().text, text));
  addAttachments(composer, attachments);
}
