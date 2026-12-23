import { useState } from 'react';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { mfToast } from '@/lib/toast';

/** Stop for the reader's own run. It counts as stopping until the worker reports the end. */
export function useBotStop(running: boolean, stop: () => Promise<void>) {
  const [stopping, setStopping] = useState(false);
  if (stopping && !running) setStopping(false);
  return {
    running,
    stopping,
    target: 'the turn',
    stop: () => {
      if (!running || stopping) return;
      setStopping(true);
      stop().catch((failure: unknown) => {
        setStopping(false);
        mfToast.error('Could not stop the turn', { description: errorText(failure, 'Try again.') });
      });
    },
  };
}
