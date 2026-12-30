import { useBootRestoring } from '../runtime/boot-restore';
import { useOwnListReady } from '../runtime/use-worker-index';

/** The app has reopened the last session, or had none: what is opened from here on stays open. */
export function useStartSettled(): boolean {
  const restoring = useBootRestoring();
  return useOwnListReady() && !restoring;
}
