import { useState } from 'react';
import type { Account } from '../cloud/account';
import { refreshCloud, useSharedWork } from '../cloud/workspace';
import { formatCloudError, isRevisionConflict } from '../cloud-team/cloud-errors';
import { transientCloudFailure } from '../cloud/transient';
import type { Assignment } from './assignments';

interface Tick {
  busy: boolean;
  done: boolean;
  /** Why the last try failed. */
  reason?: string;
}

async function setDone({ api }: Account, { project, issue }: Assignment, done: boolean) {
  const status = done ? 'done' : 'open';
  const send = (revision: number) => api.updateIssue(project.id, issue.id, { revision, status });
  try {
    await send(issue.revision);
  } catch (error) {
    if (!isRevisionConflict(error)) throw error;
    const latest = await api.issue(project.id, issue.id);
    if (latest.status !== status) await send(latest.revision);
  }
}

/** Marks the team's tasks on Today done or open, and keeps what couldn't be saved until it is or stops mattering. */
export function useTeamTicks() {
  const work = useSharedWork();
  const [ticks, setTicks] = useState<Readonly<Record<string, Tick>>>({});
  const put = (id: string, tick: Tick | undefined) =>
    setTicks(({ [id]: _, ...rest }) => (tick ? { ...rest, [id]: tick } : rest));
  async function tick(task: Assignment, done: boolean) {
    const { id } = task.issue;
    if (!work || ticks[id]?.busy) return;
    put(id, { busy: true, done });
    try {
      await setDone(work.account, task, done);
      put(id, undefined);
    } catch (error) {
      const silent = 'Mainframe Cloud didn’t answer';
      const reason = transientCloudFailure(error) ? silent : formatCloudError(error, silent).replace(/\.$/, '');
      put(id, { busy: false, done, reason });
    } finally {
      void refreshCloud();
    }
  }
  return { tick, ticks, ready: !!work?.open };
}
