import { workerLabel } from '@/features/projects/placement/worker-client';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { problemText } from './problems';
import { openRequest } from './requests';

/** Opens the approval window, or says why it can't. */
export async function reviewRequest(id: string) {
  const workerId = getActiveDaemon().id;
  try {
    await openRequest(id);
  } catch (error) {
    mfToast.error('This request can’t be opened', { description: problemText(error, workerLabel(workerId)) });
  }
}
