import { useRef } from 'react';
import type { ConsultDraft, FileReference, ProjectBot } from '@qlan-ro/mainframe-types';
import { checkReferenceDestination } from '@/features/chat/file-reference/destination';
import type { UploadAttachmentItem } from '@/lib/api/attachments';
import { projectBots } from '@/lib/api/project-bots';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { homeOf } from '../bot-listings';
import { questionContext } from '../turn-context';
import type { ConsultRow } from './ConsultReceipt';

interface Source {
  projectId: string;
  bots: ProjectBot[];
  conversation: string;
}

/** What a session asks: from its own chat, after `messageId` when it has messages. */
export interface Asking {
  chatId: string;
  question: string;
  messageId?: string;
  draft?: ConsultDraft;
  file?: FileReference;
  attachments?: UploadAttachmentItem[];
}

export function useLocalConsult({ projectId, bots, conversation }: Source) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const pending = useRef<{ id: string; key: string; messageId?: string } | null>(null);
  async function loadDrafts() {
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    const drafts = await projectBots.consultDrafts(port, projectId, conversation);
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    return drafts.filter((d) => d.projectId === projectId);
  }
  async function consult(
    botId: string,
    { chatId, question, messageId, draft, file, attachments }: Asking,
  ): Promise<ConsultRow | undefined> {
    const bot = bots.find((b) => b.id === botId);
    if (!bot || bot.shared || worker !== getActiveDaemon() || (draft && draft.projectId !== projectId))
      throw new Error('Choose an available private bot and draft.');
    const fresh = await projectBots.list(port, homeOf(botId, projectId));
    const target = fresh.bots.find((b) => b.id === botId);
    if (worker !== getActiveDaemon() || !target || target.coordinator || target.shared || target.name !== bot.name)
      throw new Error('Choose the bot again.');
    if (file) await checkReferenceDestination(worker.id);
    const context = await questionContext({ workerId: worker.id, projectId });
    const key = JSON.stringify([chatId, botId, question, draft, file, attachments]);
    if (pending.current?.key !== key) pending.current = { id: crypto.randomUUID(), key, messageId };
    const { id: requestId, messageId: anchor } = pending.current;
    const request = {
      requestId,
      homeChatId: chatId,
      messageId: anchor,
      question,
      draft,
      fileReference: file,
      attachments,
      ...context,
    };
    const sent = await projectBots.consult(port, projectId, botId, request);
    if (worker !== getActiveDaemon()) return;
    pending.current = null;
    return { botId, name: bot.name, question, chatId: sent.chatId, messageId: anchor };
  }
  return { consult, loadDrafts };
}
