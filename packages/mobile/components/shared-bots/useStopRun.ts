import { useState } from 'react';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

/** Stops a shared bot's run once, however often it is tapped. */
export function useStopRun(stop: () => Promise<void>) {
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    if (stopping) return;
    setStopping(true);
    setError('');
    try {
      await stop();
    } catch (failure) {
      setError(errorText(failure, 'Couldn’t stop the run. Try again.'));
    } finally {
      setStopping(false);
    }
  }
  return { stopping, error, run: () => void run() };
}
