import { useEffect, useMemo, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import type { BotMention } from '@/features/chat/composer/bot-mentions';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import type { HomeRef } from './placement/consult-links';
import { loadRemoteConsults } from './placement/remote-consult';
import { originKey, usePlacement, type RemoteBot } from './placement/placement-store';
import { workerLabel } from './placement/worker-client';

const NONE: RemoteBot[] = [];

function merge(current: ConsultRow[], rows: ConsultRow[]) {
  const keys = new Set(rows.map(consultKey));
  return [...current.filter((c) => !keys.has(consultKey(c))), ...rows];
}

/** This Home's consults: those on this worker, then those it sent to other workers. */
export function useConsults(port: number, home: HomeRef) {
  const [history, setHistory] = useState<ConsultRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [refresh, reload] = useState(0);
  const { workerId, projectId, chatId } = home;
  useEffect(() => {
    let active = true;
    const current = () => active && getActiveDaemon().id === workerId;
    void projectBots.consults(port, projectId, chatId).then(
      (rows) => {
        if (!current()) return;
        setHistory((list) => merge(list, rows));
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    void loadRemoteConsults({ workerId, projectId, chatId }).then(({ rows, unavailable }) => {
      if (!current()) return;
      setHistory((list) => merge(list, rows));
      setUnavailable(unavailable);
    });
    return () => {
      active = false;
    };
  }, [port, workerId, projectId, chatId, refresh]);
  function add(row: ConsultRow) {
    setHistory((list) => [row, ...list.filter((c) => consultKey(c) !== consultKey(row))]);
  }
  return { history, add, failed, unavailable, retry: () => reload((n) => n + 1) };
}

export const remoteMentionId = ({ workerId, projectId, botId }: RemoteBot) =>
  `remote:${JSON.stringify([workerId, projectId, botId])}`;

/** Private specialists this project placed on other workers, as @mention choices. */
export function useRemoteSpecialists(home: HomeRef) {
  const bots = usePlacement((p) => p.remoteBots[originKey(home)] ?? NONE);
  const mentions = useMemo<BotMention[]>(
    () =>
      bots.map((bot) => ({
        id: remoteMentionId(bot),
        name: bot.name,
        shared: false,
        worker: workerLabel(bot.workerId),
      })),
    [bots],
  );
  return { bots, mentions };
}
