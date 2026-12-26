/** "Restart to update": every message box as an outbox record, which the next start puts back into its box. */
import { hasUnplacedNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { watchOwner } from '../outbox/scope';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { writtenThreads } from './take-drafts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftOpening } from '@/features/sessions/new-thread/draft-opening';
import { temporaryAt } from '@/features/sessions/new-thread/draft-privacy';
import { waitingDrafts } from '@/features/sessions/new-thread/draft-carry';
import { boxOf, forStorage, writtenChats } from '@/features/sessions/new-thread/unsent-in-chat';
import { hasMovingDrafts } from '../outbox/move-records';
import { hasDiffComments } from '../tools/bodies/kept-diff-comments';
import { forgetTyped, saveBox, saveParked } from '../outbox/keep-box';
import { NO_DRAFT, scope, useOutbox } from '../outbox/outbox';
import { lostNames, type OutboxRecord } from '../outbox/record';
import { isEmptyDraft, parkedDrafts, type DraftStash } from './draft-stash';

const records = () => useOutbox.getState().records;
export class RestartBlocked extends Error {}

export function watchRestart() {
  const owner = watchOwner();
  const places = [...writtenThreads()].map((thread) => watchPlace(thread));
  return () => owner() && places.every((current) => current());
}

function save(worker: string, chat: string, draft: DraftStash, open = false) {
  if (isEmptyDraft(draft)) return;
  if (draft.incomplete) throw new RestartBlocked('An attachment is still loading. Wait for it before restarting.');
  if (open && isDraftOpening(chat)) throw new RestartBlocked('Wait for the draft to finish opening before restarting.');
  const temporary = chat === NO_DRAFT && draft.setup ? draft.setup.temporary === true : temporaryAt(chat, worker);
  if (temporary !== false) throw new RestartBlocked('A draft may be temporary. Send it or clear it before restarting.');
  const box = forStorage(draft);
  if (open) saveBox(chat, box, true);
  else saveParked(scope(chat, 0, worker), box);
}

const wouldBeLost = ({ state, inQueue, temporary, unsaved }: OutboxRecord) =>
  state !== 'accepted' && !inQueue && (state === 'sending' || temporary !== false || unsaved);

export function saveRestartDrafts(notify?: (files: string[]) => void): () => void {
  if (hasUnplacedNotes()) throw new RestartBlocked('Finish the open file comment before restarting.');
  if (hasDiffComments()) throw new RestartBlocked('Add or discard unfinished diff comments before restarting.');
  if (hasMovingDrafts() || records().some((r) => r.token))
    throw new RestartBlocked('A message is being moved or edited. Try restarting again in a moment.');
  const before = new Set(records().map(({ id }) => id));
  const added = () => records().filter(({ id }) => !before.has(id));
  const forget = (copies: readonly OutboxRecord[]) => copies.forEach(({ id }) => forgetTyped(id));
  const worker = getActiveDaemon().id;
  try {
    for (const chat of writtenChats()) save(worker, chat, boxOf(chat), true);
    for (const [other, chat, draft] of parkedDrafts()) if (other !== worker) save(other, chat, draft);
    for (const waiting of waitingDrafts()) {
      if (waiting.temporary)
        throw new RestartBlocked('A draft may be temporary. Send it or clear it before restarting.');
      save(waiting.worker, NO_DRAFT, waiting.message);
    }
    if (records().some(wouldBeLost)) throw new Error('Cannot save every draft');
    const names = new Set(records().flatMap(lostNames));
    if (names.size) notify?.([...names]);
  } catch (error) {
    forget(added());
    throw error;
  }
  const copies = added();
  return () => forget(copies);
}
