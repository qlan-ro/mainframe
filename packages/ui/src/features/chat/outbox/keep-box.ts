import { dataOf, idOf } from '../composer/attachment-adapter';
import { composeDraft, isCapture, referenceId, taskId, type Beside } from '../composer/draft-content/compose-message';
import type { DraftItem } from '../composer/draft-content/draft-content-store';
import { temporaryAt } from '@/features/sessions/new-thread/draft-privacy';
import { getDraftConfig, type DraftCfg } from '@/features/sessions/runtime/draft-config';
import { itemsOf, proseOnly } from '../composer/draft-content/draft-rest';
import { isEmptyDraft, type DraftStash } from '../runtime/draft-stash';
import { add, getRecord, scope, change, drop, recordsOf, setupInBox, placedIn, type NewRecord } from './outbox';
import type { OutboxRecord, SubmittedDraft } from './record';
import { belongs, type Scope } from './scope';
type UploadedFile = NonNullable<NonNullable<OutboxRecord['message']>['attachments']>[number];

interface BoxFile {
  name: string;
  data?: string;
  /** Its picture may have another name in the message it came from. */
  capture?: true;
  id?: string;
}

/** The daemon's copy of a file that came back into the box with a message. */
export function uploadsIn(
  rows: readonly OutboxRecord[],
): (file: BoxFile) => { id: string; file: UploadedFile } | undefined {
  const known = rows.flatMap(({ message, fileNames }) => {
    const { attachments = [], attachmentIds = [] } = message ?? {};
    if (attachments.length === attachmentIds.length)
      return attachments.map((file, index) => ({ id: attachmentIds[index]!, file }));
    return attachmentIds.flatMap((id, index) => {
      const matches = attachments.filter((file) => file.name === fileNames?.[index]);
      return matches.length === 1 ? [{ id, file: matches[0]! }] : [];
    });
  });
  return ({ name, data, capture }) =>
    data ? known.find(({ file }) => file.data === data && (capture || file.name === name)) : undefined;
}

export const messageOf = ({ text, items, references }: SubmittedDraft, beside?: Beside) =>
  composeDraft(text, references, items, beside);

function draftOf({ text, rest = proseOnly() }: DraftStash): SubmittedDraft {
  return { text, items: itemsOf(rest), references: rest.bound.references, attachments: [] };
}

/** What `messageOf` needs of a box besides its draft. */
function besideOf({ attachments, rest }: DraftStash, setup?: DraftCfg): Beside {
  const targets = [...(setup?.task ? [taskId(setup.task)] : []), ...(rest?.file ? [referenceId(rest.file)] : [])];
  const files = attachments.map((file) => ({
    id: idOf(file) ?? '',
    name: file.name,
    image: file.type.startsWith('image/'),
  }));
  return { files, targets, prompt: setup?.task?.prompt };
}

/** The files of a box: those the daemon has, and the names of those that go when the app does. */
function filesOf(rows: readonly OutboxRecord[], box: DraftStash) {
  const captures = box.rest?.bound.items.filter(isCapture) ?? [];
  const { attachments: pictures } = messageOf(draftOf(box));
  const uploadOf = uploadsIn(rows);
  const shots = captures.map(({ imageDataUrl }, index): BoxFile => {
    return { name: pictures[index]!.name, data: imageDataUrl.split(',')[1], capture: true };
  });
  const files = [
    ...shots,
    ...box.attachments.map((file): BoxFile => ({ name: file.name, data: dataOf(file), id: idOf(file) })),
  ];
  const found = files.map(uploadOf);
  // A record's pictures come first, so without one of them the rest could not be told apart.
  const whole = shots.every((_, index) => found[index]);
  return {
    files,
    uploaded: whole ? found.flatMap((upload) => upload ?? []) : [],
    lost: files.filter((_, index) => !whole || !found[index]).map(({ name }) => name),
    // Those a restart brings back, or this run still holds when the daemon has none.
    ids: files.flatMap(({ capture, id = '', data }, index) =>
      !capture && (whole && found.some(Boolean) ? found[index] : data) ? [id] : [],
    ),
    cards: files.flatMap(({ capture, id = '', data }) => (!capture && data !== undefined ? [id] : [])),
  };
}

/** How many files of the messages to a chat, in its box or in a row, quitting the app takes. */
export function filesAtRisk(chat: string, box: DraftStash): 'all' | 'some' | undefined {
  const { uploaded, lost } = filesOf(placedIn(chat), box);
  const rows = recordsOf(chat).filter(({ state, aside }) => (state !== 'placed' || aside) && state !== 'accepted');
  const isUploaded = ({ message }: OutboxRecord) => (message?.attachmentIds?.length ?? 0) > 0;
  const inMemory = ({ message, draft }: OutboxRecord) => (message?.attachments ?? draft?.attachments ?? []).length > 0;
  const atRisk = lost.length > 0 || box.rest?.file || rows.some((row) => !isUploaded(row) && inMemory(row));
  if (!atRisk) return undefined;
  return uploaded.length > 0 || rows.some(isUploaded) ? 'some' : 'all';
}

type Message = NonNullable<OutboxRecord['message']>;
function changed(row: OutboxRecord, message: Message) {
  const before = row.original ?? row.message;
  if (!before || (!row.original && row.changed)) return true;
  const reference = (m: Message) => JSON.stringify(m.sendMeta?.turnContext?.fileReference);
  const files = (m: Message) => m.attachments ?? [];
  return (
    before.text !== message.text ||
    reference(before) !== reference(message) ||
    files(before).length !== files(message).length ||
    files(before).some((file, i) => {
      const next = files(message)[i];
      return !next || file.name !== next.name || file.data !== next.data;
    })
  );
}

function missing(rows: OutboxRecord[], message: Message) {
  const names = new Set(message.attachments?.map((file) => file.name));
  const reference = message.sendMeta?.turnContext?.fileReference;
  if (reference) names.add(reference.name);
  return rows.flatMap((r) => r.lost ?? []).filter((name) => !names.has(name));
}

/** False while the box is on its way, or lacks a file it came back without. */
export function canLeaveBox(chat: string, message: Message) {
  const rows = placedIn(chat);
  return !rows.some((r) => r.token) && !missing(rows, message).length;
}

export function submitBox(chat: string, input: NewRecord & { message: Message }) {
  const rows = placedIn(chat);
  input = { ...input, temporary: temporaryAt(chat) };
  if (!canLeaveBox(chat, input.message)) return;
  const [first] = rows;
  if (!first) return add(scope(chat), input);
  const same = rows.length === 1 && !changed(first, input.message);
  const again = change(first.id, ['placed'], () => ({
    ...input,
    state: 'sending',
    key: same ? first.key : crypto.randomUUID(),
    maybe: same ? first.maybe : undefined,
    messageId: undefined,
    lost: undefined,
    localFiles: undefined,
    original: undefined,
    changed: undefined,
    box: undefined,
    queued: undefined,
    stopped: undefined,
    written: undefined,
    reason: undefined,
    remedy: undefined,
    cloud: input.setup?.taskKey === first.setup?.taskKey ? first.cloud : scope(chat).cloud,
  }));
  return again?.id;
}

export function recordOf(rows: OutboxRecord[], box: DraftStash, setup?: DraftCfg) {
  const written = draftOf(box);
  const { uploaded, lost, files, ids, cards } = filesOf(rows, box);
  const fileReference = box.rest?.file?.reference;
  const message: Message = {
    text: messageOf(written, besideOf(box, setup)).body,
    ...(fileReference && { sendMeta: { turnContext: { fileReference } } }),
    ...(uploaded.length && { attachmentIds: uploaded.map((u) => u.id) }),
    ...(files.length && {
      attachments: files.flatMap(({ name, data }, i) =>
        data === undefined
          ? []
          : [
              {
                name,
                data,
                mediaType: box.attachments[i - (files.length - box.attachments.length)]?.type ?? 'image/png',
              },
            ],
      ),
    }),
  };
  const first = rows[0];
  const original = first?.original ?? (!first?.changed ? first?.message : undefined);
  const different = first && (rows.length > 1 || changed(first, message));
  const absent = missing(rows, message);
  return {
    state: 'placed',
    box: true,
    temporary: setup?.temporary === true,
    setup,
    draft: { ...written, files: ids, cards },
    message,
    lost: absent.length ? absent : undefined,
    localFiles: lost,
    fileNames: uploaded.map((u) => u.file.name),
    changed: different ? true : undefined,
    original,
  } as const;
}

export function saveBox(chat: string, box: DraftStash, durable = false) {
  const rows = placedIn(chat);
  const setup = getDraftConfig(chat) ?? setupInBox(chat);
  if (isEmptyDraft(box) || rows.some((r) => r.token)) return;
  const [first, ...others] = rows;
  if (!first && !durable) return;
  const temporary = temporaryAt(chat);
  if (temporary === undefined) {
    if (durable) throw new Error('Cannot save a private draft.');
    return;
  }
  const record = { ...recordOf(rows, box, setup), temporary };
  if (!first) return add(scope(chat), record, true);
  const next = change(first.id, ['placed'], () => record, undefined, durable);
  if (!next) throw new Error('Couldn’t save your message.');
  if (!next.unsaved) for (const r of others) drop(r.id, ['placed']);
  return next.id;
}

/** A box that is not open: one on another worker, or of a new session that waits. */
export function saveParked(place: Scope, box: DraftStash) {
  const prior = box.boxId && getRecord(box.boxId);
  if (!prior) return add(place, { ...recordOf([], box, box.setup), id: box.boxId }, true);
  if (
    !belongs(prior, place) ||
    prior.chat !== place.chat ||
    !change(prior.id, ['placed'], () => recordOf([prior], box, box.setup), undefined, true)
  )
    throw new Error('Could not save your message.');
  return prior.id;
}

export function keepBox(chat: string, box: DraftStash, typed: readonly DraftItem[]) {
  saveBox(chat, box, true);
  if (!typed.length) return;
  const bound = { items: typed, references: {} };
  const config = getDraftConfig(chat);
  const setup = config && { ...config, task: undefined, taskKey: undefined };
  const record = { ...recordOf([], { text: '', attachments: [], rest: { bound } }, setup), typed: true } as const;
  // A hand-off that is still open keeps its own.
  const known = recordsOf(chat).find((r) => r.typed && r.state === 'placed' && !r.token);
  if (!known) return add(scope(chat), record, true);
  if (!change(known.id, ['placed'], () => record, undefined, true)) throw new Error('Couldn’t save your message.');
}

export function forgetTyped(id: string | undefined) {
  drop(id, ['placed']);
}
