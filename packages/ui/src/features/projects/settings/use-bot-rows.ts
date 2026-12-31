import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { useAdapters } from '@/store/adapters';
import { activeSessionCustom } from '../../sessions/view-model/chat-to-thread-custom';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';
import type { Audience } from '../../shared-bots/audience';
import { useSharedBots } from '../../shared-bots/bots';
import { useProjectBotsElsewhere } from '../placement/mac-bots';
import { choiceLabel, useWorkerChoices } from '../placement/WorkerSelect';
import {
  coordinatorSlot,
  coordinatorWorker,
  usePlacement,
  type Origin,
  type RemoteBot,
} from '../placement/placement-store';
import { useActiveWorkerId, workerApi, workerLabel } from '../placement/worker-client';
import { botRows, placeKey, type WorkerRead } from './bot-rows';

/** What each worker last returned, so an offline worker's bots keep their details. In memory only. */
const lastRead = new Map<string, BotDirectory>();

async function readPlace(place: Origin): Promise<WorkerRead> {
  const key = placeKey(place);
  try {
    const data = await (await workerApi(place.workerId)).directory(place.projectId);
    lastRead.set(key, data);
    return { data };
  } catch (error) {
    const failed = error instanceof Error ? error.message : `${workerLabel(place.workerId)} didn’t answer.`;
    return { data: lastRead.get(key), failed };
  }
}

/** The bot lists of other workers, read there again whenever a bot joins or leaves. */
function useWorkerReads(remote: RemoteBot[]) {
  const [reads, setReads] = useState<Record<string, WorkerRead>>({});
  const round = useRef(0);
  const keys = JSON.stringify([...new Set(remote.map(placeKey))].sort());
  const bots = remote.map((b) => b.botId).join();
  const listed = useRef({ keys, bots });
  const paired = useRemoteDaemons();
  /** Resolves once the rows show what every worker answered. A save started before a move calls it after. */
  const reload = useCallback(async () => {
    const mine = ++round.current;
    const { keys, bots } = listed.current;
    const readKey = async (key: string) => {
      const [workerId, projectId] = JSON.parse(key) as [string, string];
      const read = await readPlace({ workerId, projectId });
      if (round.current === mine) setReads((all) => ({ ...all, [key]: { ...read, bots } }));
    };
    await Promise.all((JSON.parse(keys) as string[]).map(readKey));
  }, []);
  useEffect(() => {
    listed.current = { keys, bots };
    void reload();
  }, [keys, bots, reload, paired]);
  const current = Object.fromEntries(
    Object.entries(reads).map(([key, read]) => [key, { ...read, stale: read.bots !== bots }]),
  );
  return { reads: current, reload };
}

export function useBotRows(projectId: string, directory: BotDirectory, audience?: Audience) {
  const workerId = useActiveWorkerId();
  const origin = useMemo(() => ({ workerId, projectId }), [workerId, projectId]);
  const choices = useWorkerChoices();
  const adapters = useAdapters();
  const threads = useThreadItems();
  const shared = useSharedBots(projectId);
  const remote = useProjectBotsElsewhere(origin);
  const { reads, reload } = useWorkerReads(remote);
  const pinned = usePlacement((p) => !!p.pins[coordinatorSlot(origin)]);
  const runsOn = usePlacement((p) => coordinatorWorker(p, origin));
  const rows = botRows({
    origin,
    directory,
    coordinatorWorker: runsOn,
    coordinatorPinned: pinned,
    remote,
    reads,
    shared,
    cloudWorkers: audience?.workers ?? [],
    adapters,
    chatModel: (chatId) =>
      chatId ? activeSessionCustom({ id: chatId, remoteId: chatId, status: 'regular' }, threads) : undefined,
    workerName: (id) => (id === workerId ? workerLabel(id) : choiceLabel(choices, id)),
  });
  return { rows, origin, reload };
}
