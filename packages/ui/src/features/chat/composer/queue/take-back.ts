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
import { ownedBack, WINDOW_ID } from './held-row';
import { takeKeptDraft } from './kept-drafts';
import { restoreFile } from './returning';
import { draftOfSent, type LoadedFile } from './sent-text';

export interface TakeBackHost {
  port: number;
  chatId: string;
  threadId: string;
  composer: DraftComposer;
  current: () => boolean;
  /** Asks the daemon to take the message out of its queue. */
  takeQueued: (messageId: string) => Promise<QueueTakeBack>;
}

type Message = Pick<QueuedMessageRef, 'messageId' | 'content' | 'attachmentIds' | 'timestamp'>;
type Verdict = { kind: 'back'; message?: Message } | { kind: 'sent' | 'queued' | 'unsure' };

const FILES_LOST = 'its files could not be loaded.';

export async function loadFiles(
  { port, chatId }: Pick<TakeBackHost, 'port' | 'chatId'>,
  ids: readonly string[] = [],
): Promise<LoadedFile[]> {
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

const askingHere = (row: HeldMessage) => ownedBack(row) && row.back?.state === 'asking';
const loadingHere = (row: HeldMessage) => ownedBack(row) && row.back?.state === 'loading';

function place(host: TakeBackHost, row: HeldMessage, message: Message, files: readonly LoadedFile[]): boolean {
  const { messageId } = row;
  const here = host.current();
  const placed = useHeldQueue.getState().transition(host.chatId, messageId, loadingHere, {
    content: message.content,
    attachmentIds: message.attachmentIds,
    refused: undefined,
    unconfirmed: undefined,
    back: { ...row.back, state: 'field', by: here ? WINDOW_ID : undefined },
  });
  if (!placed || !here) return false;
  const saved = row.back?.files;
  const draft = saved
    ? { text: message.content, items: [], references: {}, attachments: saved.map(restoreFile) }
    : (takeKeptDraft(messageId, message.content) ?? draftOfSent(message.content, files));
  restoreDraft(host.threadId, host.composer, draft, 'below');
  return true;
}

function settle(host: TakeBackHost, row: HeldMessage, verdict: Verdict): Message | undefined {
  const { transition } = useHeldQueue.getState();
  if (verdict.kind === 'back') {
    const message = verdict.message ?? row;
    const taken = transition(host.chatId, row.messageId, askingHere, {
      content: message.content,
      attachmentIds: message.attachmentIds,
      back: { state: 'loading', stopped: row.back?.stopped, by: WINDOW_ID },
    });
    return taken ? message : undefined;
  }
  const changed = transition(
    host.chatId,
    row.messageId,
    askingHere,
    verdict.kind === 'unsure' ? { back: undefined, unconfirmed: true } : null,
  );
  if (changed && verdict.kind === 'sent') {
    mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
  }
  return undefined;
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
  if (!useHeldQueue.getState().byChat[host.chatId]?.some((r) => r.messageId === row.messageId && askingHere(r)))
    return false;
  const verdict = await ask(host, row.messageId);
  if (verdict.kind === 'queued') {
    mfToast.error('Could not take the message back', { description: 'It is still queued.' });
  }
  const message = settle(host, row, verdict);
  return !!message && place(host, row, message, files);
}

export async function editHeld(host: TakeBackHost, row: HeldMessage): Promise<void> {
  const { transition } = useHeldQueue.getState();
  if (
    !transition(host.chatId, row.messageId, (r) => !r.claim && !r.back && r.content === row.content, {
      back: { state: 'loading', by: WINDOW_ID },
    })
  )
    return;
  try {
    const files = await loadFiles(host, row.attachmentIds);
    place(host, row, row, files);
  } catch (error) {
    transition(host.chatId, row.messageId, loadingHere, { back: undefined });
    throw error;
  }
}

/** Rows this window has just taken over: a Stop's, or what a closed window had not finished. In time order. */
export async function bringBack(host: TakeBackHost, rows: readonly HeldMessage[]): Promise<void> {
  const ready = await Promise.all(
    rows.map(async (row) => {
      let message: Message = row;
      if (row.back?.state === 'asking') {
        let verdict = await (row.back.stopped ? ask : standing)(host, row.messageId);
        if (!row.back.stopped && verdict.kind === 'queued') verdict = await ask(host, row.messageId);
        const returned = settle(host, row, verdict);
        if (!returned) return undefined;
        message = returned;
      }
      try {
        return { row, message, files: await loadFiles(host, message.attachmentIds) };
      } catch (error) {
        console.warn('[queue] could not load the files of a returned message', { messageId: row.messageId, error });
        useHeldQueue
          .getState()
          .transition(host.chatId, row.messageId, loadingHere, { back: undefined, refused: FILES_LOST });
        return undefined;
      }
    }),
  );
  for (const item of ready) if (item) place(host, item.row, item.message, item.files);
}
