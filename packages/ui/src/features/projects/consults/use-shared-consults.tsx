import { useMemo, useRef, useState } from 'react';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { ConsultRefused } from '../../chat/composer/bot-mentions';
import { projectAccess } from '../../cloud/workspace';
import { sendSharedConsult } from '../../shared-bots/api';
import { useSharedBotList } from '../../shared-bots/bots';
import { useBotSession } from '../../shared-bots/use-bot-session';
import type { Scope } from '../../shared-bots/audience';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { ConsultRow } from './ConsultReceipt';
import type { ConsultResult } from './consult-result';
import type { HomeRef } from '../placement/consult-links';

/** `question` only until the app restarts: it stays on the bot's worker, which answers with it. */
type Link = { botId: string; id: string; question?: string };
export type SharedTarget = { localId: string; scope: Scope; bot: SharedBot };

function links(key: string): Link[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data)
      ? data.filter((row) => typeof row?.botId === 'string' && typeof row?.id === 'string')
      : [];
  } catch {
    return [];
  }
}

function receipt(target: SharedTarget, { id, question = '' }: Link): ConsultRow {
  const { id: botId, name } = target.bot;
  return { chatId: id, botId, name, face: faceFromId(botId), question, shared: target };
}

function address(scope: Scope, bot: SharedBot) {
  return 'team:' + JSON.stringify([scope.project.membershipId, bot.workerId, bot.id, bot.audienceRevision]);
}

const storageKey = ({ workerId, projectId, chatId }: HomeRef, scope?: Scope) =>
  'mf:shared-consults:' + JSON.stringify([workerId, projectId, chatId, scope?.project.membershipId]);

export function useSharedConsults(home: HomeRef) {
  const { projectId: localId, workerId } = home;
  const { scope, list } = useSharedBotList(localId);
  const key = storageKey(home, scope);
  const pending = useRef<{ key: string; requestId: string } | null>(null);
  const [last, remember] = useState<{ key: string; rows: Link[] }>();
  const records = useMemo(() => (last?.key === key ? last.rows : links(key)), [last, key]);
  const history = records.flatMap((row) => {
    const bot = list?.bots.find((b) => b.id === row.botId);
    return bot && scope ? [receipt({ localId, scope, bot }, row)] : [];
  });
  const mentions = useMemo(
    () =>
      scope && list
        ? list.bots.map((bot) => ({
            id: address(scope, bot),
            name: bot.name,
            shared: true,
            face: faceFromId(bot.id),
            description: bot.purpose,
            worker: bot.workerName,
          }))
        : [],
    [scope, list],
  );

  /** Asks from `asking`, which a draft becomes only once it has a chat; the sent consult's key. */
  async function send(asking: HomeRef, id: string, question: string) {
    const bot = scope && list?.bots.find((b) => address(scope, b) === id);
    const current = () =>
      getActiveDaemon().id === workerId && projectAccess(localId)?.project.membershipId === scope?.project.membershipId;
    if (!scope || !bot || !current()) throw new ConsultRefused('Choose a shared bot you can still access.');
    const askingKey = storageKey(asking, scope);
    const attempt = JSON.stringify([askingKey, id, question]);
    if (pending.current?.key !== attempt) pending.current = { key: attempt, requestId: crypto.randomUUID() };
    const sent = await sendSharedConsult(localId, bot, question, pending.current.requestId);
    pending.current = null;
    if (!current()) return;
    const kept = (last?.key === askingKey ? last.rows : links(askingKey)).filter(
      (row) => row.id !== sent.id || row.botId !== bot.id,
    );
    const rows = [{ botId: bot.id, id: sent.id, question }, ...kept];
    remember({ key: askingKey, rows });
    try {
      localStorage.setItem(askingKey, JSON.stringify(rows.map(({ botId, id: sentId }) => ({ botId, id: sentId }))));
    } catch {
      // The worker has the request. Retrying would send it twice.
    }
    return sharedKey(bot.id, sent.id);
  }
  return { history, mentions, send };
}

export const sharedKey = (botId: string, id: string) => JSON.stringify(['shared', botId, id]);

export function useSharedResult(target: SharedTarget, id: string): ConsultResult {
  const { state } = useBotSession(target.scope, target.bot, id);
  if (state.status === 'lost') return { answer: '', status: state.message, tone: 'fail', settled: true };
  if (state.status === 'offline')
    return { answer: '', status: 'Waiting for the shared bot’s worker', tone: 'warning', settled: false };
  if (state.status === 'loading') return { answer: '', status: 'Loading…', settled: false };
  const session = state.session;
  if (session?.id !== id || session.membershipId !== target.scope.project.membershipId || session.kind !== 'consult')
    return { answer: '', status: 'Request unavailable', tone: 'fail', settled: true };
  const question = session.rows.find((row) => row.role === 'user')?.text;
  const answer = session.rows
    .filter((row) => row.role === 'assistant')
    .map((row) => row.text)
    .join('\n\n');
  if (session.waiting) return { question, answer, status: 'Needs your attention', tone: 'warning', settled: false };
  if (session.running) return { question, answer, status: 'Working…', settled: false };
  return answer
    ? { question, answer, settled: true }
    : { question, answer, status: 'Waiting for an answer…', settled: false };
}
