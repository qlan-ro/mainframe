/** A message the daemon does not have yet, and what of it may be written to disk. States and rules: `outbox.ts`. */
import type { Attachment } from '@assistant-ui/react';
import type { PromptRemedy, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import type { DraftItem } from '../composer/draft-content/draft-content-store';
import { upgraded } from './old-drafts';
import { packSources, unpackSources, type StoredRecord } from './comment-sources';

/** A composer's content as it was submitted. Never changed after. */
export interface SubmittedDraft {
  readonly text: string;
  readonly items: readonly DraftItem[];
  readonly attachments: readonly Attachment[];
  /** Ids of the files that went with it, in order, for the notes on them. */
  readonly files?: readonly string[];
  /** Ids of the files in the record's message, in order. In memory only, as those files are. */
  readonly cards?: readonly string[];
  readonly references: Readonly<Record<string, string>>;
}

export type OutboxState = 'sending' | 'failed' | 'uncertain' | 'asking' | 'returned' | 'placed' | 'accepted';

/** What goes out. `clientId`, `chatId` and `idempotencyKey` are the record's own. */
type OutgoingMessage = Omit<PendingUserMessage, 'clientId' | 'chatId' | 'idempotencyKey' | 'status' | 'createdAt'>;

export interface OutboxRecord {
  readonly id: string;
  /** The Cloud account, for a project worker. */
  readonly account: string;
  readonly worker: string;
  /** The chat, or the draft until it became one. */
  readonly chat: string;
  readonly key: string;
  readonly state: OutboxState;
  /** When it was written, which is also its place among the others. */
  readonly at: number;
  readonly database?: string;
  readonly cloud?: string;
  readonly resuming?: true;
  readonly token?: symbol;
  readonly pending?: symbol;
  // A late removal of this prompt may be our own unanswered take-back.
  readonly returnOnRemoval?: symbol;
  readonly answer?: 'sent' | 'removed' | 'taken' | 'back' | 'refused' | 'uncertain';
  readonly inQueue?: true;
  readonly changed?: true;
  readonly original?: OutgoingMessage;
  readonly localFiles?: readonly string[];
  readonly typed?: true;
  /** Set aside by the person: it waits in a row, not in the message box. */
  readonly aside?: true;
  /** How far before the end of its text the caret stood, until it is back there. */
  readonly caretFromEnd?: number;
  readonly fileNames?: readonly string[];
  readonly by: string;
  /** Undefined until the chat is known to be temporary or not. */
  readonly temporary?: boolean;
  /** Undefined until its chat exists. */
  readonly message?: OutgoingMessage;
  readonly draft?: SubmittedDraft;
  readonly setup?: DraftCfg;
  readonly projectId?: string;
  /** The id the daemon last gave it. */
  readonly messageId?: string;
  /** The first message of a new session. */
  readonly first?: true;
  /** It came out of the daemon's queue, so it shows as a queue row. */
  readonly queued?: true;
  /** A Stop took it out. */
  readonly stopped?: true;
  /** The page has no message box: a failed one keeps its bubble. */
  readonly bubble?: true;
  /** Handed to the connection. */
  readonly written?: true;
  /** An earlier attempt may be in. */
  readonly maybe?: true;
  readonly reason?: string;
  readonly remedy?: PromptRemedy;
  /** Not a message that was sent, but what stood in the message box when its chat went on the move. */
  readonly box?: true;
  /** Names of what a restart lost: files not uploaded, and a referenced file. */
  readonly lost?: readonly string[];
  /** The storage refused it: it lives as long as this window. */
  readonly unsaved?: true;
}

const CLOSED = 'Mainframe closed before it was confirmed.';

function storedItem(item: DraftItem): DraftItem {
  const { id, note } = item;
  if (item.kind === 'quote') {
    const { kind, quote, source, markdown, from, app } = item;
    return { kind, id, note, quote, source, markdown, from, app };
  }
  if (item.kind === 'note') return { kind: item.kind, id, note, on: item.on, name: item.name };
  if (item.kind === 'capture') {
    const { kind, type, selector, region } = item;
    return { kind, id, note, type, selector, region, imageDataUrl: '' };
  }
  const { kind, filePath, startLine, endLine, lineContent, locationState, anchor } = item;
  return { kind, id, note, filePath, startLine, endLine, lineContent, locationState, anchor };
}

function storedSetup(setup: DraftCfg | undefined): DraftCfg | undefined {
  if (!setup) return undefined;
  const { task, ...rest } = setup;
  return { ...rest, ...(task && { task: { title: task.title, prompt: task.prompt } }) };
}

export function lostNames({ message, draft, lost = [], localFiles = [] }: OutboxRecord): string[] {
  const uploaded = (message?.attachmentIds?.length ?? 0) > 0;
  const files = uploaded ? [] : (message?.attachments ?? draft?.attachments ?? []).map(({ name }) => name);
  const reference = message?.sendMeta?.turnContext?.fileReference?.name;
  return [...new Set([...lost, ...localFiles, ...files, ...(reference ? [reference] : [])])];
}

/**
 * The listed fields, and nothing else, reach the disk, with at most `room` characters of the files commented on.
 * Undefined: this record must not be written.
 */
export function stored(record: OutboxRecord, room: number): string | undefined {
  if (record.temporary !== false) return undefined;
  const { id, account, worker, chat, key, state, at, by, database, cloud } = record;
  const { inQueue, changed, typed, aside, caretFromEnd, fileNames, projectId, messageId, message, draft } = record;
  const { first, queued, stopped, bubble, box, written, maybe, reason, remedy, setup } = record;
  const lost = lostNames(record);
  const delivery = message?.sendMeta?.delivery;
  const { items, sources } = packSources((draft?.items ?? []).map(storedItem), room);
  return JSON.stringify({
    ...{ id, account, worker, chat, key, state, at, by, database, cloud, temporary: false },
    ...{ inQueue, changed, typed, aside, caretFromEnd, fileNames, projectId, messageId, answer: record.answer },
    ...{ first, queued, stopped, bubble, box, written, maybe, reason, remedy, setup: storedSetup(setup) },
    ...(lost.length > 0 && { lost }),
    ...(sources.length > 0 && { sources }),
    ...(message && {
      message: {
        text: message.text,
        attachmentIds: message.attachmentIds,
        ...(delivery && { sendMeta: { delivery } }),
      },
    }),
    ...(draft && {
      draft: {
        text: draft.text,
        references: draft.references,
        items,
        attachments: [],
        files: draft.files ?? draft.attachments.map((file) => file.id),
      },
    }),
  } satisfies StoredRecord);
}

const STATES: readonly string[] = ['sending', 'failed', 'uncertain', 'asking', 'returned', 'placed', 'accepted'];

export function parsed(json: string | null): OutboxRecord | undefined {
  if (!json) return undefined;
  try {
    const value = JSON.parse(json) as StoredRecord;
    const whole = [value.id, value.worker, value.chat, value.key, value.by].every((part) => typeof part === 'string');
    return whole && STATES.includes(value.state) && typeof value.at === 'number'
      ? unpackSources(upgraded(value))
      : undefined;
  } catch {
    return undefined;
  }
}

/** What the daemon gave back differs, by an edit from any device, from what went out. Undefined: it does not. */
export function givenBack(
  { message }: OutboxRecord,
  back: Pick<QueuedMessageRef, 'content' | 'attachmentIds'>,
): Partial<OutboxRecord> | undefined {
  const { content: text, attachmentIds } = back;
  const files = (ids: readonly string[] = []) => ids.join('\n');
  if (text === message?.text && files(attachmentIds) === files(message.attachmentIds)) return undefined;
  return { draft: undefined, message: { ...message, text, attachments: undefined, attachmentIds } };
}

/**
 * The daemon has it in its queue, and no window waits for the answer: one closed, or lost its connection. The daemon's
 * row shows it. It is kept because only this copy knows its comments and quotes, should the person take it back.
 */
export const isLeftInQueue = ({ inQueue }: OutboxRecord): boolean => !!inQueue;

/** Its window went: what it was doing stopped halfway. */
export function orphaned(record: OutboxRecord): OutboxRecord {
  const { state, written, maybe } = record;
  if (state === 'asking') return { ...record, resuming: true };
  if (state === 'placed') {
    if (record.aside) return record;
    const { answer, changed } = record;
    return {
      ...record,
      state: 'returned',
      typed: undefined,
      answer: answer === 'sent' && !changed ? answer : undefined,
      maybe: answer ? (answer === 'uncertain' ? true : undefined) : maybe,
    };
  }
  if (state !== 'sending' || record.inQueue) return record;
  return {
    ...record,
    reason: CLOSED,
    ...(written || maybe ? { state: 'uncertain', maybe: true } : { state: 'failed' }),
  };
}
