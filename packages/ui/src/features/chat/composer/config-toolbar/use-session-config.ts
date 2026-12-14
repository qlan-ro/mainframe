import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { AdapterInfo, AdapterModel, Chat } from '@qlan-ro/mainframe-types';
import {
  readSessionConfig,
  withSessionCaps,
  withSessionModels,
  type SessionConfigView,
} from '@qlan-ro/mainframe-client-core/sessions/session-config-view';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

/** The chat's settings as its session on this window's connection lists them; undefined until it is set up there. */
export function useSessionConfig(chat: Chat | null): SessionConfigView | undefined {
  const store = chat ? getAcpFacadeClient(chat.adapterId).config : null;
  const sessionId = chat?.id ?? null;
  const subscribe = useCallback((listener: () => void) => store?.subscribe(listener) ?? (() => {}), [store]);
  const read = () => (store && sessionId ? store.get(sessionId) : undefined);
  const options = useSyncExternalStore(subscribe, read, read);
  return useMemo(() => options && readSessionConfig(options), [options]);
}

/** The chat's provider and model, limited to what its session offers. */
export function withSessionCatalog<T extends { adapter: AdapterInfo | null; model: AdapterModel | null }>(
  resolved: T,
  view: SessionConfigView | undefined,
): T {
  if (!view) return resolved;
  const { adapter, model } = resolved;
  return {
    ...resolved,
    adapter: adapter && withSessionModels(adapter, view),
    model: model && withSessionCaps(model, view),
  };
}
