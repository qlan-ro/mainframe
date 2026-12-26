import { useEffect } from 'react';
import { chatExists } from '@/lib/api/chats';
import { readWorkerId } from '@/lib/api/worker-id';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { purge, recordsHere } from '@/features/chat/outbox/outbox';
import { outboxOpened, startReconciling } from '@/features/chat/outbox/reconcile';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { stashedChats, takeStash } from '@/features/chat/runtime/draft-stash';
import { isDraftSessionId } from '@/store/layout-persist';
import { daemonWs } from '../../../lib/daemon/ws-client';

async function forgetGoneChats(port: number, current: () => boolean) {
  const local = getActiveDaemon().kind === 'local';
  await outboxOpened();
  if (!current()) return;
  const rows = recordsHere().filter((r) => !isDraftSessionId(r.chat));
  const database = local && rows.some((r) => r.database) ? await readWorkerId(port).catch(() => undefined) : undefined;
  if (!current()) return;
  const eligible = rows.filter((r) => !local || (database && r.database === database));
  const chats = new Set([...stashedChats(), ...eligible.map((r) => r.chat)]);
  for (const chat of chats) {
    if (isDraftSessionId(chat)) continue;
    void chatExists(chat)
      .then((exists) => {
        if (exists === false && current()) {
          purge((r) => eligible.includes(r) && r.chat === chat);
          takeStash(chat);
        }
      })
      .catch((error: unknown) => console.warn('[outbox] could not check a session', { chat, error }));
  }
}
export function useOutboxUpkeep() {
  const port = useDaemonPort();
  const worker = getActiveDaemon().id;
  useEffect(() => {
    const stop = startReconciling(port);
    let version = 0;
    const run = () => {
      const mine = ++version;
      if (daemonWs.connected) void forgetGoneChats(port, () => mine === version && worker === getActiveDaemon().id);
    };
    run();
    const off = daemonWs.subscribeConnection(run);
    return () => {
      ++version;
      off();
      stop();
    };
  }, [port, worker]);
}
