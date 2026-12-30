import { unplacedNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { settlePicks } from '../composer/draft-content/open-picks';
import { watchOwner } from '../outbox/scope';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { writtenThreads, readDraft } from './take-drafts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftSessionId } from '@/store/layout-persist';
import { isDraftOpening } from '@/features/sessions/new-thread/draft-opening';
import { temporaryAt } from '@/features/sessions/new-thread/draft-privacy';
import { waitingDrafts } from '@/features/sessions/new-thread/draft-carry';
import { chatIdOf, forStorage } from '@/features/sessions/new-thread/unsent-in-chat';
import { movingDraft } from '../outbox/move-records';
import { unfinishedDiffs } from '../tools/bodies/kept-diff-comments';
import { forgetTyped, saveBox, saveParked } from '../outbox/keep-box';
import { NO_DRAFT, scope, useOutbox } from '../outbox/outbox';
import { lostNames, type OutboxRecord } from '../outbox/record';
import { writtenNow } from '../outbox/open-composers';
import { isEmptyDraft, parkedDrafts, joinDrafts, type DraftStash } from './draft-stash';
import { restartLocation } from './restart-location';

const records = () => useOutbox.getState().records;
export class RestartBlocked extends Error {}

export function watchRestart() {
  const owner = watchOwner();
  const worker = getActiveDaemon().id;
  const places = draftsNow().flatMap(([thread, draft]) =>
    isEmptyDraft(draft) ? [] : [{ thread, current: watchPlace(thread) }],
  );
  return () => {
    if (!owner()) return 'The worker or account changed. Check the update menu before restarting.';
    for (const { thread, current } of places) {
      if (current()) continue;
      const draft = readDraft(thread);
      if (isEmptyDraft(draft)) continue;
      const location = restartLocation(worker, chatIdOf(thread) ?? thread, draft);
      if (location) return `The draft in ${location} changed. Check it before restarting.`;
    }
  };
}

interface Box {
  worker: string;
  chat: string;
  draft: DraftStash;
  open?: boolean;
  temporary?: boolean;
}

function draftsNow() {
  const composers = writtenNow();
  return [...writtenThreads(composers)].map(
    (id) =>
      [
        id,
        readDraft(
          id,
          composers.filter((c) => c.threadId === id),
        ),
      ] as const,
  );
}

export function restartBoxes(): Box[] {
  const worker = getActiveDaemon().id;
  const byChat = new Map<string, DraftStash>();
  for (const [thread, draft] of draftsNow()) {
    const chat = chatIdOf(thread) ?? thread;
    const previous = byChat.get(chat);
    byChat.set(chat, previous ? joinDrafts(previous, draft) : draft);
  }
  return [
    ...[...byChat].map(([chat, draft]) => ({ worker, chat, draft, open: true })),
    ...parkedDrafts().flatMap(([other, chat, draft]) => (other === worker ? [] : [{ worker: other, chat, draft }])),
    ...waitingDrafts().map(({ worker, message, temporary }) => ({ worker, chat: NO_DRAFT, draft: message, temporary })),
  ];
}

const privateDraft = (where: string) =>
  `The draft in ${where} may be temporary. Send it or clear it before restarting.`;
const cannotSave = (where: string) => `Couldn’t save the message in ${where}. Send it or clear it before restarting.`;

function inspect({ worker, chat, draft, open, temporary }: Box) {
  if (isEmptyDraft(draft)) return {};
  const where = restartLocation(worker, chat, draft);
  const opening = open && isDraftSessionId(chat) && isDraftOpening(chat);
  const privacy =
    chat === NO_DRAFT
      ? draft.setup?.temporary === true || temporary
      : (temporaryAt(chat, worker) ?? draft.parked?.temporary);
  if (!where) return { save: !opening && !draft.incomplete && privacy === false };
  if (opening) return { reason: `Wait for ${where} to finish opening before restarting.` };
  if (draft.incomplete) return { reason: `Wait for the attachment in ${where} to finish loading before restarting.` };
  if (privacy !== false) return { reason: privateDraft(where) };
  return { where, save: true };
}

function recordProblem(r: OutboxRecord, after: boolean) {
  const where = restartLocation(r.worker, r.chat);
  if (!where) return;
  if (r.token) return `A message in ${where} is being edited. Try restarting again in a moment.`;
  if (r.state === 'accepted' || r.inQueue || (!after && r.state === 'placed')) return;
  if (r.state === 'sending') return `Wait for the message in ${where} to finish sending before restarting.`;
  if (r.temporary !== false) return privateDraft(where);
  if (after && r.unsaved) return cannotSave(where);
}

export function restartProblem(entries: Box[], after = false) {
  const moving = movingDraft();
  if (moving) {
    const where = restartLocation(moving.workerId, moving.chatId);
    return where
      ? `A message in ${where} is being moved. Try restarting again in a moment.`
      : 'Wait for the session move to finish before restarting.';
  }
  for (const [worker, chat] of unfinishedDiffs()) {
    const where = restartLocation(worker, chat);
    if (where) return `Add or discard unfinished diff comments in ${where} before restarting.`;
  }
  for (const { worker, thread, file } of unplacedNotes()) {
    const where = restartLocation(worker, chatIdOf(thread) ?? thread);
    if (where) return `Finish the comment on ${file} in ${where} before restarting.`;
  }
  for (const entry of entries) {
    const { reason } = inspect(entry);
    if (reason) return reason;
  }
  for (const r of records()) {
    const reason = recordProblem(r, after);
    if (reason) return reason;
  }
}

function save(entry: Box) {
  const { where, save } = inspect(entry);
  if (!save) return;
  const { worker, chat, draft, open } = entry;
  try {
    const box = forStorage(draft);
    if (open) saveBox(chat, box, true);
    else saveParked(scope(chat, 0, worker), box);
  } catch (error) {
    if (where) throw new RestartBlocked(cannotSave(where));
    console.warn('[restart] could not save an unavailable draft', error);
  }
}

export function saveRestartDrafts(notify?: (files: string[]) => void): () => void {
  settlePicks();
  const entries = restartBoxes();
  const problem = restartProblem(entries);
  if (problem) throw new RestartBlocked(problem);
  const before = new Set(records().map(({ id }) => id));
  const added = () => records().filter(({ id }) => !before.has(id));
  const forget = (copies: readonly OutboxRecord[]) => copies.forEach(({ id }) => forgetTyped(id));
  try {
    for (const entry of entries) save(entry);
    const blocked = restartProblem([], true);
    if (blocked) throw new RestartBlocked(blocked);
    const names = new Set(records().flatMap(lostNames));
    if (names.size) notify?.([...names]);
  } catch (error) {
    forget(added());
    throw error;
  }
  const copies = added();
  return () => forget(copies);
}
