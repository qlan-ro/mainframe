/** What a waiting run asks for: its own question, or what the agent session it started holds. */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { gateKind } from '@/features/request-toasts/request-model';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';

export type AskReason = 'permission' | 'question' | 'plan';

const nothing = () => {};

/** Without a session it is the run's own question. */
export function useAskReason(chatId?: string | null): AskReason {
  const port = useKnownDaemonPort();
  const registered = useSyncExternalStore(chatControllerRegistry.subscribe, () =>
    chatId ? chatControllerRegistry.get(chatId) : undefined,
  );
  const controller = chatId && port ? (registered ?? chatControllerRegistry.getOrCreate(chatId, port)) : undefined;
  const subscribe = useCallback(
    (listener: () => void) => controller?.subscribeState(listener) ?? nothing,
    [controller],
  );
  const permissions = useSyncExternalStore(subscribe, () => controller?.getState().interactions.permissions);
  useEffect(() => controller?.subscribeLive(false), [controller]);
  if (!chatId) return 'question';
  const entry = permissions && Object.values(permissions)[0];
  const kind = entry ? gateKind(entry) : 'tool';
  return kind === 'tool' ? 'permission' : kind;
}
