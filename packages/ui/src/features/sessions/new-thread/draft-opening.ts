import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { UNPICKED_PROJECT, useNewThreadSwitchPending } from './new-thread-switch-pending';

type Pending = ReturnType<typeof useNewThreadSwitchPending.getState>;
type Ready = ReturnType<typeof useNewThreadReady.getState>;
const isSwitching = ({ count, targetProjectId }: Pending) =>
  count > 0 && targetProjectId !== undefined && targetProjectId !== UNPICKED_PROJECT;
const isInitializing = (threadId: string) => (ready: Ready) =>
  ready.getInitialization(threadId).status === 'initializing';

/** A place was picked for this new session and is not set up yet. */
export const isDraftOpening = (threadId: string): boolean =>
  isSwitching(useNewThreadSwitchPending.getState()) || isInitializing(threadId)(useNewThreadReady.getState());

export function useIsDraftOpening(threadId: string): boolean {
  const switching = useNewThreadSwitchPending(isSwitching);
  const initializing = useNewThreadReady(isInitializing(threadId));
  return switching || initializing;
}
