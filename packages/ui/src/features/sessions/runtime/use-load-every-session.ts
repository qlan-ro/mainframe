import { useEffect } from 'react';
import { useAui } from '@assistant-ui/react';
import { useSessionListLoadState } from './list-load-state';

/** More than any list holds, and the largest number the daemon accepts. */
const ALL = 2 ** 32 - 1;

/** The newest sessions load first, so the window opens fast. The rest follow at once (D74). */
export function useLoadEverySession(): void {
  const { threads } = useAui();
  const more = useSessionListLoadState((s) => s.more && s.loaded && !s.pending && !s.failed);
  useEffect(() => {
    if (!more) return;
    useSessionListLoadState.setState({ limit: ALL });
    void threads.reload();
  }, [more, threads]);
}
