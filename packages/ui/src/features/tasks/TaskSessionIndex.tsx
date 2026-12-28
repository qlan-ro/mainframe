import { useEffect, useMemo, type ReactNode } from 'react';
import { useAui } from '@assistant-ui/react';
import type { TaskKey } from '@qlan-ro/mainframe-types';
import { useSharedWork } from '../cloud/workspace';
import { useThreadItems } from '../sessions/runtime/use-thread-items';
import { threadItemsToSessionItems } from '../sessions/view-model/chat-to-thread-custom';
import { TaskSessions } from './task-sessions';
import { importTaskSessions } from './import-task-sessions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';

const told = new Set<string>();
function sayImportFailed(worker: string) {
  if (told.has(worker)) return;
  told.add(worker);
  mfToast.error('Couldn’t import task sessions. Mainframe will try again next time.');
}

export function TaskSessionIndex({ port, children }: { port: number; children: ReactNode }) {
  const threads = useThreadItems();
  const aui = useAui();
  const projects = useSharedWork()?.snapshot?.projects;
  useEffect(() => {
    const worker = getActiveDaemon().id;
    void importTaskSessions(port, projects)
      .then(async (changed) => {
        if (changed) await aui.threads.reload();
      })
      .catch(() => sayImportFailed(worker));
  }, [aui, port, projects]);
  const index = useMemo(() => {
    const map = new Map<TaskKey, string[]>();
    const sessions = threadItemsToSessionItems(threads).filter((s) => s.custom.taskKey);
    sessions.sort((a, b) => (b.custom.createdAt ?? 0) - (a.custom.createdAt ?? 0));
    for (const {
      custom: { taskKey },
      remoteId,
    } of sessions) {
      if (!remoteId || !taskKey) continue;
      const ids = map.get(taskKey) ?? [];
      ids.push(remoteId);
      map.set(taskKey, ids);
    }
    return map;
  }, [threads]);
  return <TaskSessions.Provider value={index}>{children}</TaskSessions.Provider>;
}
