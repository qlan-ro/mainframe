import { useCallback, useEffect, useState } from 'react';

/** How long the "stopping" state may outlast a Stop tap before Stop is offered again. */
export const STOP_SETTLE_TIMEOUT_MS = 15_000;

/**
 * Stop with a "stopping" state. Interrupting a turn can take seconds while the
 * CLI finishes a tool call, so the tap would otherwise look missed. The state
 * lasts until the run settles; if the daemon never reports that, Stop comes
 * back after STOP_SETTLE_TIMEOUT_MS so a lost interrupt can be retried.
 */
export function useStopRun(chatId: string, isWorking: boolean, interrupt: () => void) {
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!isWorking) setRequested(false);
  }, [isWorking]);

  useEffect(() => setRequested(false), [chatId]);

  useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => setRequested(false), STOP_SETTLE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [requested]);

  const stop = useCallback(() => {
    if (requested) return;
    setRequested(true);
    interrupt();
  }, [requested, interrupt]);

  return { isStopping: requested && isWorking, stop };
}
