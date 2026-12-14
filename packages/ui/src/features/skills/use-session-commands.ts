import { useCallback, useSyncExternalStore } from 'react';
import type { SlashCommand } from '@qlan-ro/mainframe-client-core/sessions/session-commands';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

/** The session's slash commands on its adapter's connection; undefined until it has been set up there. */
export function useSessionCommands(
  adapterId: string | null | undefined,
  sessionId: string | null,
): readonly SlashCommand[] | undefined {
  const store = adapterId ? getAcpFacadeClient(adapterId).commands : null;
  const subscribe = useCallback((listener: () => void) => store?.subscribe(listener) ?? (() => {}), [store]);
  const read = () => (store && sessionId ? store.get(sessionId) : undefined);
  return useSyncExternalStore(subscribe, read, read);
}
