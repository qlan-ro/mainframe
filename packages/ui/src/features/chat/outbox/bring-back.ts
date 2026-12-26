/**
 * A record on its way into a message box: Edit, the pencil, a Stop, or what a closed window left halfway. The record
 * stays until all of it is in, and the box is checked again after every wait.
 */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { samePlace } from '@/features/sessions/new-thread/draft-place';
import { sayRemoved } from '@/features/sessions/new-thread/move-draft';
import { getDraftConfig, patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { getAttachment } from '@/lib/api/attachments';
import { queuedMessageStatus, type QueueTakeBack } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useFileReferences } from '../file-reference/file-reference-store';
import { accept, change, claim, drop } from './outbox';
import type { OutboxRecord, OutboxState } from './record';
import { restoreWhole, type DraftComposer, type RestorableDraft } from './restore-draft';
import { draftOfSent, type LoadedFile } from './sent-text';
import { liveWindows } from './windows';

export interface BoxHost {
  port: number;
  threadId: string;
  composer: DraftComposer;
  current: () => boolean;
  takeQueued: (messageId: string) => Promise<QueueTakeBack>;
  askBack: (ref: QueuedMessageRef) => Promise<string>;
}

const toFile = (name: string, type: string, data: string): LoadedFile => ({
  file: new File([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], name, { type }),
  data,
});

/** What the message was written as; else what went out, with its files. */
async function draftOf(record: OutboxRecord, port: number): Promise<RestorableDraft> {
  const { draft, message, lost, chat } = record;
  const pictures = draft?.items.every((item) => item.kind !== 'capture' || item.imageDataUrl !== '');
  const uploaded = message?.attachmentIds ?? [];
  const whole = pictures && (uploaded.length === 0 || draft!.attachments.length > 0 || draft!.items.some(isCapture));
  if (draft && whole) return draft;
  if (message && uploaded.length > 0) {
    const files = await Promise.all(uploaded.map((id) => getAttachment(port, chat, id)));
    return draftOfSent(
      message.text,
      files.map(({ name, mediaType, data }) => toFile(name, mediaType, data)),
    );
  }
  if (!draft)
    return draftOfSent(
      message?.text ?? '',
      message?.attachments?.map((f) => toFile(f.name, f.mediaType, f.data)) ?? [],
    );
  // The pictures are gone; what was written about them is not.
  const notes = lost ? draft.items.flatMap((item) => (isCapture(item) && item.note ? [item.note] : [])) : [];
  const items = draft.items.filter((item) => !isCapture(item));
  return { ...draft, items, text: [draft.text, ...notes].filter(Boolean).join('\n\n') };
}
const isCapture = ({ kind }: { kind: string }) => kind === 'capture';

/** The draft may run elsewhere now: what belongs to the old place stays there, as when it moved. */
function fitted(threadId: string, { setup }: OutboxRecord, draft: RestorableDraft) {
  const here = getDraftConfig(threadId);
  if (setup?.task && here && !here.task && samePlace(setup, here)) {
    const task = { taskKey: setup.taskKey, task: setup.task };
    return { draft, then: () => patchDraftConfig(threadId, task) };
  }
  const text = [draft.text, setup?.task?.prompt].filter(Boolean).join('\n\n');
  if (!setup || !here || samePlace(setup, here)) return { draft: { ...draft, text } };
  const { items, references } = draft;
  const then = () => sayRemoved(threadId, { items: [...items], references: { ...references }, waiting: [] }, setup);
  return { draft: { ...draft, text, items: [], references: {} }, then };
}

async function place(host: BoxHost, record: OutboxRecord, at: 'above' | 'below'): Promise<boolean> {
  const { threadId, composer, current, port } = host;
  const { draft, then } = fitted(threadId, record, await draftOf(record, port));
  if (!current() || !(await restoreWhole(threadId, composer, draft, { place: at, current }))) return false;
  then?.();
  const reference = record.message?.sendMeta?.turnContext?.fileReference;
  if (reference) useFileReferences.getState().choose(threadId, { reference, workerId: getActiveDaemon().id });
  change(record.id, [record.state], () => ({ state: 'placed' }));
  return true;
}

/** Edit. Resolves true once the whole message is in the box; until then its row stays. */
export async function editRecord(host: BoxHost, id: string, at: 'above' | 'below'): Promise<boolean> {
  return (await claim(id, ['failed', 'uncertain', 'returned'], (record) => place(host, record, at))) ?? false;
}

const FILES_LOST = { state: 'failed', reason: 'its files could not be loaded.' } as const;

/** A Stop's messages, or those of a window that closed. */
async function bringBack(host: BoxHost, id: string): Promise<void> {
  await claim(id, ['asking', 'returned'], async (record) => {
    const due = record.state === 'asking' ? await asked(host, record) : record;
    if (!due) return;
    await place(host, due, 'below').catch((error: unknown) => {
      console.warn('[outbox] could not load the files of a returned message', { id, error });
      change(id, ['returned'], () => FILES_LOST);
    });
  });
}

/** In the order they were written. `alive`: another open window is bringing back what it asked for. */
export async function collect(host: BoxHost, records: readonly OutboxRecord[]): Promise<void> {
  const alive = await liveWindows();
  for (const { id, state, by, stopped } of records) {
    if (!host.current()) return;
    if (state === 'returned' || (state === 'asking' && (stopped || !alive.has(by)))) await bringBack(host, id);
  }
}

type Verdict =
  | { kind: 'back'; message?: Pick<QueuedMessageRef, 'content' | 'attachmentIds'> }
  | { kind: 'sent' | 'queued' | 'unsure' };

async function verdictOn(host: BoxHost, { chat, messageId = '' }: OutboxRecord): Promise<Verdict> {
  try {
    const reply = await host.takeQueued(messageId);
    if (reply.outcome === 'cancelled') return { kind: 'back', message: reply.message };
    if (reply.outcome === 'sent') return { kind: 'sent' };
  } catch (error) {
    console.warn('[outbox] taking a message back failed', { chat, messageId, error });
  }
  try {
    const { state } = await queuedMessageStatus(host.port, chat, messageId);
    if (state === 'not_found') return { kind: 'back' };
    return { kind: state === 'delivered' ? 'sent' : state === 'queued' ? 'queued' : 'unsure' };
  } catch (error) {
    console.warn('[outbox] could not ask where a message stands', { chat, messageId, error });
    return { kind: 'unsure' };
  }
}

const ASKING: readonly OutboxState[] = ['asking'];

/** The daemon settles the race with delivery: only what it took out of its queue comes back. */
async function asked(host: BoxHost, record: OutboxRecord): Promise<OutboxRecord | undefined> {
  const verdict = await verdictOn(host, record);
  const { id } = record;
  if (verdict.kind === 'back') {
    const text = verdict.message?.content;
    const edited = text !== undefined && text !== record.message?.text;
    return change(id, ASKING, ({ message }) => ({
      ...{ state: 'returned', key: crypto.randomUUID(), written: undefined, maybe: undefined },
      ...(edited && {
        draft: undefined,
        message: { ...message, text, attachments: undefined, attachmentIds: verdict.message?.attachmentIds },
      }),
    }));
  }
  if (verdict.kind === 'unsure') change(id, ASKING, () => ({ state: 'uncertain', maybe: true }));
  else if (verdict.kind === 'sent') accept(id);
  else drop(id);
  if (verdict.kind === 'sent') {
    mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
  } else if (verdict.kind === 'queued') {
    mfToast.error('Could not take the message back', { description: 'It is still queued.' });
  }
  return undefined;
}

/** The pencil on a queue row. */
export async function takeBack(host: BoxHost, ref: QueuedMessageRef): Promise<void> {
  await bringBack(host, await host.askBack(ref));
}
