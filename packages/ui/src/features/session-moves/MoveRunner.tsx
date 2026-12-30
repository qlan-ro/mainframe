/** Keeps moves going above the shell, which a worker switch rebuilds, and says when one arrived. */
import { useEffect } from 'react';
import { workerInSentence } from '@/lib/daemon/local-target';
import { mfToast } from '@/lib/toast';
import { useActiveDaemon } from '../daemon/active-daemon-context';
import type { DaemonSwitch } from '../daemon/switch-options';
import { fixedWorker } from './fixed-worker';
import { settleSavedMoves } from './move-runner';
import { isWatched } from './moves';
import { showOn } from './open-continuation';
import { describeProblem } from './review-rules';
import { onArrival, type Arrival } from './settle-move';

async function open({ to, chatId }: Arrival, change: DaemonSwitch) {
  const there = fixedWorker(to);
  try {
    await showOn(to, await there.target(), chatId, change);
  } catch (error) {
    mfToast.error('Couldn’t open the session', { description: describeProblem(error).title });
  } finally {
    there.close();
  }
}

function announce(arrival: Arrival, change: DaemonSwitch) {
  const { from, to, title, nextStep } = arrival;
  const action = { label: 'Open', onClick: () => void open(arrival, change) };
  if (nextStep)
    return mfToast.error('The agent didn’t get its next step. Send it yourself.', { description: nextStep, action });
  if (isWatched(from.workerId, from.chatId)) return;
  mfToast.success(`${title ? `“${title}”` : 'Your session'} moved to ${workerInSentence(to.label)}`, { action });
}

export function MoveRunner() {
  const { switchTo } = useActiveDaemon();
  useEffect(() => void settleSavedMoves(), []);
  useEffect(() => onArrival((arrival) => announce(arrival, switchTo)), [switchTo]);
  return null;
}
