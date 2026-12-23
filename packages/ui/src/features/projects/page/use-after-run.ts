import { useEffect, useRef } from 'react';
import { isRunningFromState, useChatExtrasSelector } from '../../chat/runtime/chat-extras';

/** Calls back when the page's own conversation finishes a run, which may have made drafts or tasks. */
export function useAfterRun(refresh: () => void) {
  const running = useChatExtrasSelector((extras) => !!extras && isRunningFromState(extras.state));
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) refresh();
    wasRunning.current = running;
  }, [running, refresh]);
}
