import type { LoadedAttachment } from '@/lib/api/attachments';
import type { ParkedAt } from '../runtime/draft-stash';
import { MISSING_AFTER_MOVE } from './report-unsent';
import { isOwn } from '../composer/draft-content/draft-content-store';
import { messageOf } from './keep-box';
import { answerFields, consumeAnswer, drop, getRecord, reserve, useOutbox } from './outbox';
import type { OutboxRecord } from './record';
import { cloudId, scope, belongs, isHere } from './scope';
import { settleBox } from './reconcile';

const GOES = ['failed', 'uncertain', 'returned', 'placed'] as const;
type LoadFile = (chatId: string, id: string) => Promise<LoadedAttachment>;
type Hold = NonNullable<ReturnType<typeof reserve>>;
const moving = new Map<string, { held: Hold[]; from: ParkedAt }>();
export const movingDraft = () => moving.values().next().value?.from;
export class MessageBusy extends Error {}
const failure = () => new Error('Couldn’t save your message.');

function release(act: Hold) {
  const r = getRecord(act.before.id);
  if (!act.current() || r?.state !== 'placed' || !r.answer) return act.release();
  const placed = act.finish({});
  if (placed) settleBox(placed, r.answer);
}

export function releaseMove(id: string) {
  const held = moving.get(id)?.held;
  moving.delete(id);
  for (const act of held ?? []) release(act);
}

export function holdMove(id: string, from: ParkedAt, cloud = cloudId()) {
  const source = scope(from.chatId, 0, from.workerId, cloud);
  const rows = useOutbox.getState().records.filter((r) => belongs(r, source) && r.chat === source.chat);
  const held: Hold[] = [];
  moving.set(id, { held, from });
  for (const row of rows) {
    if (row.state === 'asking' || row.token) {
      releaseMove(id);
      throw new MessageBusy();
    }
    if (row.state === 'accepted' || row.state === 'sending') continue;
    const act = reserve(row.id, GOES, () => ({}), true);
    if (!act) {
      releaseMove(id);
      throw failure();
    }
    held.push(act);
  }
  return held;
}

async function portable(r: OutboxRecord, load: LoadFile) {
  const { draft, message, box } = r;
  const lost = new Set(r.lost);
  const ref = message?.sendMeta?.turnContext?.fileReference;
  if (ref) lost.add(ref.name);
  const pictures = draft ? messageOf(draft).attachments : [];
  for (const picture of pictures) lost.add(picture.name);
  const files = message?.attachments?.slice(pictures.length) ?? [];
  const ids = message?.attachmentIds?.slice(pictures.length) ?? [];
  const uploaded = draft?.files ?? draft?.attachments.map((file) => file.id) ?? [];
  const kept = files.length ? [...(draft?.cards ?? uploaded)] : [];
  if (!files.length)
    for (const [i, id] of ids.entries()) {
      try {
        files.push(await load(r.chat, id));
        kept.push(uploaded[i] ?? '');
      } catch {
        lost.add(r.fileNames?.[i + pictures.length] ?? id);
      }
    }
  // Quotes and notes on files go along. What is about the old checkout leaves its words.
  const plain = draft && { ...draft, items: draft.items.filter(isOwn), files: kept, cards: kept, references: {} };
  const besides = {
    files: files.map(({ name, mediaType }, i) => ({ id: kept[i] ?? '', name, image: mediaType.startsWith('image/') })),
  };
  const notes = !box && draft?.items.flatMap((item) => (isOwn(item) || !item.note ? [] : [item.note]));
  const text =
    plain && (box || pictures.length || Object.keys(draft.references).length || draft.items.length)
      ? [messageOf(plain, besides).body, ...(notes || [])].filter(Boolean).join('\n\n')
      : message?.text;
  return {
    draft: notes && notes.length ? undefined : plain,
    message: { text: text ?? '', attachments: files.length ? files : undefined },
    lost: lost.size ? [...lost] : undefined,
  };
}

function stillMoving(held: Hold[], act: Hold, r: OutboxRecord | undefined): r is OutboxRecord {
  if (!r || !act.current()) return false;
  if (r.state === 'placed' && r.answer && isHere(r)) {
    release(act);
    // Settling can replace the draft with a newer edit, so prepare that copy from scratch.
    const latest = getRecord(r.id);
    if (latest?.state === 'placed' && !latest.answer) {
      const next = reserve(r.id, ['placed'], () => ({}), true);
      if (!next) throw failure();
      held.push(next);
    }
    return false;
  }
  if (r.state === 'placed' && (r.changed || r.answer !== 'sent')) return true;
  if (r.answer !== 'sent' && r.answer !== 'removed') return true;
  consumeAnswer(r.id, act.token);
  return false;
}

export async function moveOutboxRecords(
  from: ParkedAt,
  to: ParkedAt,
  load: LoadFile,
  moveId = crypto.randomUUID() as string,
  cloud = cloudId(),
) {
  const { worker, account, chat } = scope(to.chatId, 0, to.workerId, cloud);
  const held = moving.get(moveId)?.held ?? holdMove(moveId, from, cloud);
  try {
    for (const act of held) {
      const before = getRecord(act.before.id);
      if (!stillMoving(held, act, before)) continue;
      let fields = await portable(before, load);
      const r = getRecord(before.id);
      if (!stillMoving(held, act, r)) continue;
      if (before.message !== r.message) fields = await portable(r, load);
      if (!act.current()) continue;
      if (r.box && !fields.message.text && !fields.message.attachments && !fields.lost) {
        drop(r.id, GOES, act.token);
        continue;
      }
      const missing = fields.lost?.length && r.state !== 'placed';
      const moved = act.finish(
        {
          ...answerFields(r),
          ...fields,
          pending: undefined,
          worker,
          account,
          chat,
          projectId: undefined,
          database: undefined,
          original: undefined,
          setup: undefined,
          cloud: undefined,
          messageId: undefined,
          fileNames: undefined,
          ...(missing && { state: 'failed', reason: MISSING_AFTER_MOVE }),
        },
        true,
      );
      if (!moved) throw failure();
    }
  } finally {
    releaseMove(moveId);
  }
}
