/**
 * What stands in a chat's message box, as the one record that outlives the app while the chat is on the move. It takes
 * over from the records this window put in that box, which hold older versions of the same words.
 */
import { dataOf } from '../composer/attachment-adapter';
import { composeDraft, isCapture } from '../composer/draft-content/compose-message';
import type { DraftItem } from '../composer/draft-content/draft-content-store';
import { NOTHING_LOCAL, type DraftRest } from '../composer/draft-content/draft-rest';
import { serializeComposition } from '../composer/segments/serialize-composition';
import { isEmptyDraft, type DraftStash } from '../runtime/draft-stash';
import { add, scope, change, drop, recordsOf, setupInBox } from './outbox';
import type { OutboxRecord, SubmittedDraft } from './record';
import { thisWindow } from './windows';

const placedIn = (chat: string) => recordsOf(chat).filter(({ state, by }) => state === 'placed' && by === thisWindow());

type UploadedFile = NonNullable<NonNullable<OutboxRecord['message']>['attachments']>[number];

interface BoxFile {
  name: string;
  data?: string;
  /** Its picture may have another name in the message it came from. */
  capture?: true;
}

/** The daemon's copy of a file that came back into the box with a message. */
function uploadsIn(chat: string): (file: BoxFile) => { id: string; file: UploadedFile } | undefined {
  const known = placedIn(chat).flatMap(({ message }) => {
    const { attachments = [], attachmentIds = [] } = message ?? {};
    return attachments.length === attachmentIds.length
      ? attachments.map((file, index) => ({ id: attachmentIds[index]!, file }))
      : [];
  });
  return ({ name, data, capture }) =>
    data ? known.find(({ file }) => file.data === data && (capture || file.name === name)) : undefined;
}

export function messageOf({ text, composition, items, references }: SubmittedDraft) {
  const prose = serializeComposition(composition?.committed ?? [], {
    quote: composition?.liveQuote?.text ?? null,
    text,
  });
  return composeDraft(prose, new Map(Object.entries(references)), items);
}

function draftOf({ text, rest = NOTHING_LOCAL }: DraftStash): SubmittedDraft {
  const { composition, bound }: DraftRest = rest;
  return { text, composition, ...bound, attachments: [] };
}

/** The files of a box: those the daemon has, and the names of those that go when the app does. */
function filesOf(chat: string, box: DraftStash) {
  const captures = box.rest?.bound.items.filter(isCapture) ?? [];
  const { attachments: pictures } = messageOf(draftOf(box));
  const uploadOf = uploadsIn(chat);
  const shots = captures.map(({ imageDataUrl }, index): BoxFile => {
    return { name: pictures[index]!.name, data: imageDataUrl.split(',')[1], capture: true };
  });
  const files = [...shots, ...box.attachments.map((file): BoxFile => ({ name: file.name, data: dataOf(file) }))];
  const found = files.map(uploadOf);
  // A record's pictures come first, so without one of them the rest could not be told apart.
  const whole = shots.every((_, index) => found[index]);
  return {
    uploaded: whole ? found.flatMap((upload) => upload ?? []) : [],
    lost: files.filter((_, index) => !whole || !found[index]).map(({ name }) => name),
  };
}

/** How many files of the messages to a chat, in its box or in a row, quitting the app takes. */
export function filesAtRisk(chat: string, box: DraftStash): 'all' | 'some' | undefined {
  const { uploaded, lost } = filesOf(chat, box);
  const rows = recordsOf(chat).filter(({ state }) => state !== 'placed' && state !== 'accepted');
  const isUploaded = ({ message }: OutboxRecord) => (message?.attachmentIds?.length ?? 0) > 0;
  const inMemory = ({ message, draft }: OutboxRecord) => (message?.attachments ?? draft?.attachments ?? []).length > 0;
  const atRisk = lost.length > 0 || box.rest?.file || rows.some((row) => !isUploaded(row) && inMemory(row));
  if (!atRisk) return undefined;
  return uploaded.length > 0 || rows.some(isUploaded) ? 'some' : 'all';
}

function recordOf(chat: string, box: DraftStash) {
  const draft = draftOf(box);
  const { uploaded, lost } = filesOf(chat, box);
  return {
    ...({ state: 'placed', box: true, temporary: false, setup: setupInBox(chat), draft } as const),
    message: {
      text: messageOf(draft).body,
      ...(uploaded.length > 0 && {
        attachments: uploaded.map(({ file }) => file),
        attachmentIds: uploaded.map(({ id }) => id),
      }),
    },
    lost: lost.length > 0 ? lost : undefined,
  };
}

/**
 * Keeps `box`, and apart from it the comments that were typed and are not in it. Answers with the record of those: no
 * box empties it, so it has to be dropped when the chat stays.
 */
export function keepBox(chat: string, box: DraftStash, typed: readonly DraftItem[]): string | undefined {
  if (!isEmptyDraft(box)) {
    const record = recordOf(chat, box);
    const [first, ...others] = placedIn(chat);
    if (first) change(first.id, ['placed'], () => ({ ...record, key: crypto.randomUUID(), messageId: undefined }));
    else add(scope(chat), { ...record });
    for (const { id } of others) drop(id, ['placed']);
  }
  if (typed.length === 0) return undefined;
  const bound = { items: typed, references: {} };
  return add(scope(chat), { ...recordOf(chat, { text: '', attachments: [], rest: { bound } }), setup: undefined });
}

/** The chat stayed, and the comments are where they were typed. Not after a restart, which left them only here. */
export function forgetTyped(id: string | undefined): void {
  drop(id, ['placed']);
}
