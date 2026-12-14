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

type Resolved = { adapter: AdapterInfo | null; model: AdapterModel | null; nextModel?: AdapterModel | null };

/** The chat's provider and models, limited to what its session offers. */
export function withSessionCatalog<T extends Resolved>(resolved: T, view: SessionConfigView | undefined): T {
  if (!view) return resolved;
  const { adapter, model, nextModel } = resolved;
  const capped = model && withSessionCaps(model, view);
  return {
    ...resolved,
    adapter: adapter && withSessionModels(adapter, view),
    model: capped,
    ...(nextModel !== undefined && {
      nextModel: nextModel === model ? capped : nextModel?.id ? withSessionCaps(nextModel, view) : nextModel,
    }),
  };
}
