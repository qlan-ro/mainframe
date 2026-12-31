import { useEffect, useMemo, useState } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { ApiRequestError } from '@/lib/api/http';
import { projectBots } from '@/lib/api/project-bots';
import type { BotMention } from '@/features/chat/composer/bot-mentions';
import { rememberConsults } from './consult-chats';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { loadRemoteConsults } from '../placement/remote-consult';
import type { RemoteBot } from '../placement/placement-store';
import { remoteHandoffConsult } from '../placement/remote-handoff';
import { workerLabel } from '../placement/worker-client';
import { useRemoteBots } from '../placement/mac-bots';
import { useHandoffRows } from './pending-handoffs';
import { useReread } from './use-reread';

function merge(current: ConsultRow[], rows: ConsultRow[]) {
  const keys = new Set(rows.map(consultKey));
  return [...current.filter((c) => !keys.has(consultKey(c))), ...rows];
}

interface Loaded {
  key: string;
  rows: ConsultRow[];
  failed: boolean;
  unavailable: string[];
}

const blank = (key: string): Loaded => ({ key, rows: [], failed: false, unavailable: [] });

/** A worker that takes no questions from this session has none of its consults either. */
const refusesSession = (error: unknown) => error instanceof ApiRequestError && [404, 409].includes(error.status);

/** Approved handoffs that run on other workers, newest first. Another device may have started them. */
function useRemoteHandoffs({ workerId, projectId, chatId }: HomeRef) {
  const proposals = useHandoffRows({ workerId, projectId, chatId });
  const rows = useMemo(() => {
    const home = { workerId, projectId, chatId };
    return proposals.flatMap((row) => remoteHandoffConsult(home, row) ?? []).reverse();
  }, [proposals, workerId, projectId, chatId]);
  useEffect(() => rememberConsults({ workerId, projectId, chatId }, rows), [rows, workerId, projectId, chatId]);
  return rows;
}

/** A session's consults: those on this worker, then those it sent to other workers. */
export function useConsults(port: number, home: HomeRef, { off, isHome }: { off: boolean; isHome: boolean }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const { workerId, projectId, chatId } = home;
  const [refresh, retry] = useReread(
    (chat) => chat.askedByChatId === chatId && !loaded?.rows.some((row) => row.chatId === chat.id),
  );
  const key = homeKey(home);
  useEffect(() => {
    if (off) return;
    let active = true;
    const own = { workerId, projectId, chatId };
    const ownKey = homeKey(own);
    const apply = (change: (current: Loaded) => Partial<Loaded>, rows: ConsultRow[] = []) => {
      rememberConsults(own, rows);
      if (!active || getActiveDaemon().id !== workerId) return;
      setLoaded((last) => {
        const current = last?.key === ownKey ? last : blank(ownKey);
        return { ...current, ...change(current) };
      });
    };
    void projectBots.consults(port, projectId, chatId).then(
      (rows) => apply((current) => ({ rows: merge(current.rows, rows), failed: false }), rows),
      (error: unknown) => apply(() => ({ failed: isHome || !refusesSession(error) })),
    );
    void loadRemoteConsults(own).then(({ rows, unavailable }) =>
      apply((current) => ({ rows: merge(current.rows, rows), unavailable }), rows),
    );
    return () => {
      active = false;
    };
  }, [port, workerId, projectId, chatId, refresh, off, isHome]);
  function add(row: ConsultRow, asking: HomeRef) {
    rememberConsults(asking, [row]);
    const askingKey = homeKey(asking);
    setLoaded((last) => {
      const current = last?.key === askingKey ? last : blank(askingKey);
      return { ...current, rows: [row, ...current.rows.filter((c) => consultKey(c) !== consultKey(row))] };
    });
  }
  const { rows, failed, unavailable } = loaded?.key === key ? loaded : blank(key);
  return { history: merge(rows, useRemoteHandoffs(home)), add, failed, unavailable, retry };
}

export const remoteMentionId = ({ workerId, projectId, botId }: RemoteBot) =>
  `remote:${JSON.stringify([workerId, projectId, botId])}`;

/** Private specialists this project placed on other workers, as @mention choices. */
export function useRemoteSpecialists(home: HomeRef) {
  const bots = useRemoteBots(home);
  const mentions = useMemo<BotMention[]>(
    () =>
      bots.map((bot) => ({
        id: remoteMentionId(bot),
        name: bot.name,
        shared: false,
        face: bot.face,
        worker: workerLabel(bot.workerId),
      })),
    [bots],
  );
  return { bots, mentions };
}

/** The face each bot has now, over the one its answer was read with. */
export const withFaces = (rows: ConsultRow[], here: ProjectBot[], elsewhere: RemoteBot[] = []) =>
  rows.map((row) => {
    const bot = elsewhere.find(({ botId }) => botId === row.botId) ?? here.find(({ id }) => id === row.botId);
    return { ...row, face: bot?.face ?? row.face };
  });
