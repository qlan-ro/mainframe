import { useRef } from 'react';
import type { ConsultDraft, FileReference, ProjectBot } from '@qlan-ro/mainframe-types';
import { checkReferenceDestination } from '@/features/chat/file-reference/destination';
import { projectBots } from '@/lib/api/project-bots';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import type { ConsultRow } from './ConsultReceipt';

interface Source {
  projectId: string;
  bots: ProjectBot[];
  conversation: string;
}

export function useLocalConsult({ projectId, bots, conversation }: Source, sent: (row: ConsultRow) => void) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const pending = useRef<{ id: string; key: string } | null>(null);
  async function loadDrafts() {
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    const drafts = await projectBots.consultDrafts(port, projectId, conversation);
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    return drafts.filter((d) => d.projectId === projectId);
  }
  async function consult(botId: string, question: string, draft?: ConsultDraft, file?: FileReference) {
    const bot = bots.find((b) => b.id === botId);
    if (!bot || bot.shared || worker !== getActiveDaemon() || (draft && draft.projectId !== projectId))
      throw new Error('Choose an available private bot and draft.');
    const fresh = await projectBots.list(port, projectId);
    const target = fresh.bots.find((b) => b.id === botId);
    if (worker !== getActiveDaemon() || !target || target.coordinator || target.shared || target.name !== bot.name)
      throw new Error('Choose the bot again.');
    if (file) await checkReferenceDestination(worker.id);
    const key = JSON.stringify([botId, question, draft, file]);
    const requestId = pending.current?.key === key ? pending.current.id : crypto.randomUUID();
    pending.current = { id: requestId, key };
    const { chatId } = await projectBots.consult(port, projectId, botId, {
      requestId,
      homeChatId: conversation,
      question,
      draft,
      fileReference: file,
    });
    if (worker !== getActiveDaemon()) return;
    sent({ botId, name: bot.name, question, chatId });
    pending.current = null;
  }
  return { consult, loadDrafts };
}
