import { useEffect, useState } from 'react';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { getHost } from '@/lib/host';
import { installedHere, native } from '../daemon/personal-worker';

const parts = (version: string) => {
  const [numbers = '', pre] = version.split('+')[0]!.split(/-(.*)/s);
  return { numbers: numbers.split('.').map(Number), pre };
};

/** Whether release `a` came before `b`. A pre-release comes before its release. */
export function olderRelease(a: string, b: string): boolean {
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (left.numbers[i] ?? 0) - (right.numbers[i] ?? 0);
    if (difference) return difference < 0;
  }
  if (!left.pre || !right.pre) return !!left.pre && !right.pre;
  return left.pre.localeCompare(right.pre, 'en', { numeric: true }) < 0;
}

/** The SSH install behind `worker`, when this Mac made it with an older app than this one. */
async function outdatedInstall(worker: CloudWorker): Promise<string | undefined> {
  const installed = (await installedHere()).find((w) => w.cloudWorkerId === worker.id);
  if (!installed?.version) return undefined;
  const { version } = await getHost().app.getInfo();
  return olderRelease(installed.version, version) ? installed.workerId : undefined;
}

/** Puts this app's release on the server and restarts the worker with it, which ends what runs there. */
export async function updateWorker(workerId: string) {
  await native().install(workerId);
  await native().startWorkspace(workerId);
}

/** `installId` is set while the worker can be updated from here. */
export function useOutdatedInstall(worker: CloudWorker) {
  const [installId, setInstallId] = useState<string>();
  useEffect(() => {
    let active = true;
    outdatedInstall(worker).then(
      (id) => active && setInstallId(id),
      (error: unknown) => console.warn('[project-workers] reading the installed release failed', error),
    );
    return () => {
      active = false;
    };
  }, [worker]);
  return { installId, updated: () => setInstallId(undefined) };
}
