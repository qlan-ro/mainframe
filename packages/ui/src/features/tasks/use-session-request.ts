import type { SessionCustom } from '../sessions/view-model/chat-to-thread-custom';
import { useSyncExternalStore } from 'react';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { gateKind } from '../request-toasts/request-model';

export function useSessionRequest(id: string, custom?: SessionCustom) {
  const controller = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(id));
  const subscribe = (listener: () => void) => controller?.subscribeState(listener) ?? (() => {});
  const liveFailed = useSyncExternalStore(subscribe, () => controller?.getState().runState.type === 'error');
  const permissions = useSyncExternalStore(subscribe, () => controller?.getState().interactions.permissions);
  const entry = permissions && Object.values(permissions)[0];
  const failed = liveFailed || !!custom?.failedAt;
  if (!entry) return { failed, state: custom?.waitingReason };
  const kind = gateKind(entry);
  return { failed, state: kind === 'tool' ? ('permission' as const) : kind };
}
