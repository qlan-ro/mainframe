/** "Restart to update": every message box as an outbox record, which the next start puts back into its box. */
import { isDraftSessionId } from '@/store/layout-persist';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { getDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { waitingDrafts } from '@/features/sessions/new-thread/draft-carry';
import { latest, writtenChats } from '@/features/sessions/new-thread/unsent-in-chat';
import { addBox, forgetTyped, keepBox } from '../outbox/keep-box';
import { writtenNow } from '../outbox/open-composers';
import { NO_DRAFT, placedIn, scope, useOutbox } from '../outbox/outbox';
import type { OutboxRecord } from '../outbox/record';
import { belongs, type Scope } from '../outbox/scope';
import { isEmptyDraft, parkedDrafts, type DraftStash } from './draft-stash';
import { stashOf } from './take-drafts';

const records = () => useOutbox.getState().records;
const cannotSave = () => new Error('Cannot save every draft');

/** Undefined when nobody here knows. What is written in a temporary session never goes to disk. */
function isTemporary(worker: string, chat: string): boolean | undefined {
  if (isDraftSessionId(chat)) return getDraftConfig(chat)?.temporary === true;
  const open = worker === getActiveDaemon().id && chatControllerRegistry.get(chat)?.getState().chatConfig;
  if (open) return open.temporary === true;
  const items = useWorkerSessions.getState().workers[worker]?.items;
  return items?.find(({ id, remoteId }) => (remoteId ?? id) === chat)?.custom.temporary;
}

const contentOf = (text = '', composition: unknown, items: readonly { id: string }[] = []) =>
  JSON.stringify([text, composition ?? null, items.map(({ id }) => id)]);
const holds = ({ draft }: OutboxRecord, { text, rest }: DraftStash) =>
  contentOf(draft?.text, draft?.composition, draft?.items) === contentOf(text, rest?.composition, rest?.bound.items);

function saveOpen(chat: string): void {
  const { box, apart } = latest(chat);
  if (isEmptyDraft(box) && apart.length === 0 && !getDraftConfig(chat)?.task) return;
  if (isTemporary(getActiveDaemon().id, chat) !== false) throw cannotSave();
  const moving = placedIn(chat).find((record) => record.token);
  if (!moving) keepBox(chat, box, apart);
  // The move saved the box itself, and has its record.
  else if (!holds(moving, box)) throw cannotSave();
}

function saveWaiting(place: Scope, box: DraftStash, setup?: DraftCfg): void {
  if (isEmptyDraft(box) && !setup?.task) return;
  if ((setup ? setup.temporary === true : isTemporary(place.worker, place.chat)) !== false) throw cannotSave();
  const isSaved = (record: OutboxRecord) =>
    record.state === 'placed' && belongs(record, place) && record.chat === place.chat && holds(record, box);
  if (!records().some(isSaved)) addBox(place, box, setup);
}

/** It would go with this window: only in memory, or on its way without an answer. */
const wouldBeLost = ({ state, inQueue, temporary, unsaved }: OutboxRecord) =>
  state !== 'accepted' && !inQueue && (state === 'sending' || temporary !== false || unsaved);

/** All of them or, with an error, none. The answer takes the copies away again, and no message box is touched. */
export function saveRestartDrafts(): () => void {
  const before = new Set(records().map(({ id }) => id));
  const added = () => records().filter(({ id }) => !before.has(id));
  const forget = (copies: readonly OutboxRecord[]) => copies.forEach(({ id }) => forgetTyped(id));
  try {
    const isWhole = ({ text, attachments }: Parameters<typeof stashOf>[0]) =>
      stashOf({ text, attachments }).attachments.length === attachments.length;
    if (!writtenNow().every(isWhole)) throw cannotSave();
    for (const chat of writtenChats()) saveOpen(chat);
    for (const [worker, chat, box] of parkedDrafts())
      if (worker !== getActiveDaemon().id) saveWaiting(scope(chat, 0, worker), box);
    for (const { worker, message, setup } of waitingDrafts()) saveWaiting(scope(NO_DRAFT, 0, worker), message, setup);
    if (records().some(wouldBeLost)) throw cannotSave();
  } catch (error) {
    forget(added());
    throw error;
  }
  const copies = added();
  return () => forget(copies);
}
