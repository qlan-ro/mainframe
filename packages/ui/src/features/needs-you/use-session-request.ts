import { useSyncExternalStore } from 'react';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { gateKind } from '../request-toasts/request-model';
import { describeGate } from '../request-toasts/RequestToastBody';

export function useSessionRequest(id: string) {
  const controller = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(id));
  const subscribe = (listener: () => void) => controller?.subscribeState(listener) ?? (() => {});
  const failed = useSyncExternalStore(subscribe, () => controller?.getState().runState.type === 'error');
  const permissions = useSyncExternalStore(subscribe, () => controller?.getState().interactions.permissions);
  const entry = permissions && Object.values(permissions)[0];
  if (!entry) return { failed };
  const kind = gateKind(entry);
  const state = kind === 'tool' ? ('permission' as const) : kind;
  const ask = kind === 'plan' ? 'Plan ready to review' : describeGate(entry, async () => {}, id).description;
  return { failed, state, ask };
}
