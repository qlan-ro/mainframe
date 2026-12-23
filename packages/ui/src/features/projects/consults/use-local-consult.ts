import { useRef } from 'react';
import type { BotDirectory, ConsultDraft, FileReference, ProjectBot } from '@qlan-ro/mainframe-types';
import { checkReferenceDestination } from '@/features/chat/file-reference/destination';
import { projectBots } from '@/lib/api/project-bots';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { projectRules } from '../turn-context';
import type { ConsultRow } from './ConsultReceipt';

interface Source {
  projectId: string;
  bots: ProjectBot[];
  conversation: string;
  /** The coordinator's name. */
  coordinator?: string;
}

/** What a worker answers a chat that can't ask: on older workers, any chat but the coordinator's. */
const HOME_ONLY = 'Reopen the current project Home.';

/** What a session asks: from its own chat, after `messageId` when it has messages. */
export interface Asking {
  chatId: string;
  question: string;
  messageId?: string;
  draft?: ConsultDraft;
  file?: FileReference;
}

export function useLocalConsult({ projectId, bots, conversation, coordinator }: Source) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const pending = useRef<{ id: string; key: string; messageId?: string } | null>(null);
  async function loadDrafts() {
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    const drafts = await projectBots.consultDrafts(port, projectId, conversation);
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    return drafts.filter((d) => d.projectId === projectId);
  }
  function explain(error: unknown, bot: ProjectBot, chatId: string, directory: BotDirectory) {
    if (!(error instanceof ApiRequestError) || error.message !== HOME_ONLY) return error;
    if (directory.coordinatorRevision !== undefined)
      return new ConsultRefused(
        `An archived, temporary or moved chat can’t ask a bot. Ask ${bot.name} from another chat in this project.`,
      );
    if (bots.some((b) => b.coordinator && b.chatId === chatId)) return error;
    return new ConsultRefused(
      `This worker takes questions for ${bot.name} only from ${coordinator ?? 'the coordinator'}’s chat. Ask there, or update the worker.`,
    );
  }
  async function consult(
    botId: string,
    { chatId, question, messageId, draft, file }: Asking,
  ): Promise<ConsultRow | undefined> {
    const bot = bots.find((b) => b.id === botId);
    if (!bot || bot.shared || worker !== getActiveDaemon() || (draft && draft.projectId !== projectId))
      throw new Error('Choose an available private bot and draft.');
    const fresh = await projectBots.list(port, projectId);
    const target = fresh.bots.find((b) => b.id === botId);
    if (worker !== getActiveDaemon() || !target || target.coordinator || target.shared || target.name !== bot.name)
      throw new Error('Choose the bot again.');
    if (file) await checkReferenceDestination(worker.id);
    const rules = await projectRules({ workerId: worker.id, projectId });
    const key = JSON.stringify([chatId, botId, question, draft, file]);
    if (pending.current?.key !== key) pending.current = { id: crypto.randomUUID(), key, messageId };
    const { id: requestId, messageId: anchor } = pending.current;
    const request = {
      requestId,
      homeChatId: chatId,
      messageId: anchor,
      question,
      draft,
      fileReference: file,
      projectRules: rules,
    };
    const sent = await projectBots.consult(port, projectId, botId, request).catch((error: unknown) => {
      throw explain(error, bot, chatId, fresh);
    });
    if (worker !== getActiveDaemon()) return;
    pending.current = null;
    return { botId, name: bot.name, question, chatId: sent.chatId, messageId: anchor };
  }
  return { consult, loadDrafts };
}
