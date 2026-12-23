import { useMemo, useRef, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { ConsultRefused } from '../../chat/composer/bot-mentions';
import { projectAccess } from '../../cloud/workspace';
import { sendSharedConsult } from '../../shared-bots/api';
import { useSharedBotList } from '../../shared-bots/bots';
import { useBotSession } from '../../shared-bots/use-bot-session';
import type { Scope } from '../../shared-bots/audience';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { HomeRef } from '../placement/consult-links';
import type { ConsultRow } from './ConsultReceipt';

type Link = { botId: string; id: string };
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

function receipt(target: SharedTarget, id: string): ConsultRow {
  return { chatId: id, botId: target.bot.id, name: target.bot.name, question: 'Shared request', shared: target };
}

function address(scope: Scope, bot: SharedBot) {
  return 'team:' + JSON.stringify([scope.project.membershipId, bot.workerId, bot.id, bot.audienceRevision]);
}

export function useSharedConsults(home: HomeRef, select: (key: string) => void) {
  const { projectId: localId, workerId, chatId } = home;
  const { scope, list } = useSharedBotList(localId);
  const key = 'mf:shared-consults:' + JSON.stringify([workerId, localId, chatId, scope?.project.membershipId]);
  const pending = useRef<{ key: string; requestId: string } | null>(null);
  const [last, remember] = useState<{ key: string; rows: Link[] }>();
  const records = useMemo(() => (last?.key === key ? last.rows : links(key)), [last, key]);
  const history = records.flatMap((row) => {
    const bot = list?.bots.find((b) => b.id === row.botId);
    return bot && scope ? [receipt({ localId, scope, bot }, row.id)] : [];
  });
  const mentions = useMemo(
    () =>
      scope && list
        ? list.bots.map((bot) => ({
            id: address(scope, bot),
            name: bot.name,
            shared: true,
            worker: bot.workerName,
          }))
        : [],
    [scope, list],
  );

  async function send(id: string, question: string) {
    const bot = scope && list?.bots.find((b) => address(scope, b) === id);
    const current = () =>
      getActiveDaemon().id === workerId && projectAccess(localId)?.project.membershipId === scope?.project.membershipId;
    if (!scope || !bot || !current()) throw new ConsultRefused('Choose a shared bot you can still access.');
    const attempt = JSON.stringify([key, id, question]);
    if (pending.current?.key !== attempt) pending.current = { key: attempt, requestId: crypto.randomUUID() };
    const sent = await sendSharedConsult(localId, bot, question, pending.current.requestId);
    pending.current = null;
    if (!current()) return;
    const rows = [
      { botId: bot.id, id: sent.id },
      ...records.filter((row) => row.id !== sent.id || row.botId !== bot.id),
    ];
    remember({ key, rows });
    select(sharedKey(bot.id, sent.id));
    try {
      localStorage.setItem(key, JSON.stringify(rows));
    } catch {
      // The worker has the request. Retrying would send it twice.
    }
  }
  return { history, mentions, send };
}

export const sharedKey = (botId: string, id: string) => JSON.stringify(['shared', botId, id]);

export function SharedReply({ target, id }: { target: SharedTarget; id: string }) {
  const { state } = useBotSession(target.scope, target.bot, id);
  if (state.status === 'lost') return state.message;
  if (state.status === 'offline') return 'Waiting for the shared bot’s worker';
  if (state.status === 'loading') return 'Loading…';
  const session = state.session;
  if (session?.id !== id || session.membershipId !== target.scope.project.membershipId || session.kind !== 'consult')
    return 'Request unavailable';
  const answer = session.rows
    .filter((row) => row.role === 'assistant')
    .map((row) => row.text)
    .join('\n');
  return (
    <p className="line-clamp-3 text-body whitespace-pre-wrap wrap-anywhere">
      {answer || (session.running ? 'Working…' : 'Open request')}
    </p>
  );
}
