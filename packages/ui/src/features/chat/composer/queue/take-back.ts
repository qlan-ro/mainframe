/**
 * A queued message on its way back to the field. The daemon settles the race with delivery: a message is either
 * taken out of the queue or written to the agent. Until it has said which, nothing goes into the field; when it can't
 * say, the message stays as a row that may have arrived. A record in the held store carries it across a quit.
 */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { getAttachment } from '@/lib/api/attachments';
import { queuedMessageStatus, type QueueTakeBack } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { restoreDraft, type DraftComposer } from '../unsent/restore-draft';
import { useHeldQueue, type HeldMessage } from './held-queue-store';
import { WINDOW_ID } from './held-row';
import { takeKeptDraft } from './kept-drafts';
import { restoreFile } from './returning';
import { draftOfSent, type LoadedFile } from './sent-text';

export interface TakeBackHost {
  port: number;
  chatId: string;
  threadId: string;
  composer: DraftComposer;
  /** Asks the daemon to take the message out of its queue. */
  takeQueued: (messageId: string) => Promise<QueueTakeBack>;
}

type Message = Pick<QueuedMessageRef, 'messageId' | 'content' | 'attachmentIds' | 'timestamp'>;
type Verdict = { kind: 'back'; message?: Message } | { kind: 'sent' | 'queued' | 'unsure' };

const FILES_LOST = 'its files could not be loaded.';

async function loadFiles({ port, chatId }: TakeBackHost, ids: readonly string[] = []): Promise<LoadedFile[]> {
  return Promise.all(
    ids.map(async (id) => {
      const { name, data, mediaType } = await getAttachment(port, chatId, id);
      const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
      return { file: new File([bytes], name, { type: mediaType }), data };
    }),
  );
}

async function standing({ port, chatId }: TakeBackHost, messageId: string): Promise<Verdict> {
  try {
    const { state } = await queuedMessageStatus(port, chatId, messageId);
    if (state === 'not_found') return { kind: 'back' };
    if (state === 'delivered') return { kind: 'sent' };
    return { kind: state === 'queued' ? 'queued' : 'unsure' };
  } catch (error) {
    console.warn('[queue] could not ask where a message stands', { chatId, messageId, error });
    return { kind: 'unsure' };
  }
}

async function ask(host: TakeBackHost, messageId: string): Promise<Verdict> {
  try {
    const reply = await host.takeQueued(messageId);
    if (reply.outcome === 'cancelled') return { kind: 'back', message: reply.message };
    if (reply.outcome === 'sent') return { kind: 'sent' };
  } catch (error) {
    console.warn('[queue] taking a message back failed', { chatId: host.chatId, messageId, error });
  }
  return standing(host, messageId);
}

/** Puts a message no longer queued into the field, below what is there. */
function place(host: TakeBackHost, row: HeldMessage, message: Message, files: readonly LoadedFile[]): void {
  const { messageId } = row;
  const saved = row.back?.files;
  const draft = saved
    ? { text: message.content, items: [], references: {}, attachments: saved.map(restoreFile) }
    : (takeKeptDraft(messageId, message.content) ?? draftOfSent(message.content, files));
  restoreDraft(host.threadId, host.composer, draft, 'below');
  useHeldQueue.getState().amend(host.chatId, messageId, {
    content: message.content,
    attachmentIds: message.attachmentIds,
    refused: undefined,
    unconfirmed: undefined,
    back: { ...row.back, state: 'field', by: WINDOW_ID },
  });
}

/** Settles one row by what the daemon said; true when its text is now for the field. */
function settle(host: TakeBackHost, row: HeldMessage, verdict: Verdict): boolean {
  const held = useHeldQueue.getState();
  const now = held.byChat[host.chatId]?.find(({ messageId }) => messageId === row.messageId);
  // Its sender's own Stop gave it back meanwhile, or it was removed: that settled it.
  if (now?.back?.state !== 'asking') return false;
  if (verdict.kind === 'back') return true;
  if (verdict.kind === 'unsure') {
    held.amend(host.chatId, row.messageId, { back: undefined, unconfirmed: true });
    return false;
  }
  held.remove(host.chatId, row.messageId);
  if (verdict.kind === 'sent') {
    mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
  }
  return false;
}

/** The pencil. Resolves true once the message is in the field. */
export async function takeBack(
  host: TakeBackHost,
  row: Message,
  where: { temporary?: boolean; projectId?: string },
): Promise<boolean> {
  let files: LoadedFile[];
  try {
    files = await loadFiles(host, row.attachmentIds);
  } catch (error) {
    console.warn('[queue] could not load the files of a queued message', { messageId: row.messageId, error });
    mfToast.error('Could not take the message back', {
      description: 'Its files could not be loaded. It stays queued.',
    });
    return false;
  }
  const held = useHeldQueue.getState();
  held.hold(host.chatId, row, { ...where, back: { state: 'asking', by: WINDOW_ID } });
  const record = { ...row, back: { state: 'asking' as const } };
  const verdict = await ask(host, row.messageId);
  if (verdict.kind === 'queued') {
    mfToast.error('Could not take the message back', { description: 'It is still queued.' });
  }
  if (!settle(host, record, verdict)) return false;
  const message = (verdict.kind === 'back' && verdict.message) || row;
  place(host, record, message, files);
  return true;
}

/** Edit on a row that was refused or may have arrived: its text goes to the field, under a new key when sent. */
export async function editHeld(host: TakeBackHost, row: HeldMessage): Promise<void> {
  const files = await loadFiles(host, row.attachmentIds);
  place(host, { ...row, back: { state: 'field' } }, row, files);
}

/** Rows this window has just taken over: a Stop's, or what a closed window had not finished. In time order. */
export async function bringBack(host: TakeBackHost, rows: readonly HeldMessage[]): Promise<void> {
  const ready = await Promise.all(
    rows.map(async (row) => {
      let message: Message = row;
      if (row.back?.state === 'asking') {
        // A Stop's row is still to be taken out of the queue; the pencil's was asked for by a window now closed.
        const verdict = await (row.back.stopped ? ask : standing)(host, row.messageId);
        if (!settle(host, row, verdict)) return undefined;
        if (verdict.kind === 'back' && verdict.message) message = verdict.message;
      }
      try {
        return { row, message, files: await loadFiles(host, message.attachmentIds) };
      } catch (error) {
        console.warn('[queue] could not load the files of a returned message', { messageId: row.messageId, error });
        useHeldQueue.getState().amend(host.chatId, row.messageId, { ...message, back: undefined, refused: FILES_LOST });
        return undefined;
      }
    }),
  );
  for (const item of ready) if (item) place(host, item.row, item.message, item.files);
}
