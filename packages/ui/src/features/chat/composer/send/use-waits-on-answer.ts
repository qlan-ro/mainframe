import { useChatExtrasSelector } from '../../runtime/chat-extras';

/** Whether the turn waits on an open request: a message sent now only joins the queue. */
export function useWaitsOnAnswer(): boolean {
  return useChatExtrasSelector((extras) => {
    const run = extras?.state.runState;
    return run?.type === 'running' && run.waiting === true;
  });
}
