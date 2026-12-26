import { useEffect, useSyncExternalStore } from 'react';
import { gateKind } from '@/features/request-toasts/request-model';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { StateWord } from '@/features/shared/StateWord';

export function AgentState({ chatId }: { chatId: string }) {
  const port = useKnownDaemonPort();
  if (!port) return <StateWord state="permission" />;
  return <ConnectedState port={port} chatId={chatId} />;
}
function ConnectedState({ port, chatId }: { port: number; chatId: string }) {
  const registered = useSyncExternalStore(chatControllerRegistry.subscribe, () => chatControllerRegistry.get(chatId));
  const controller = registered ?? chatControllerRegistry.getOrCreate(chatId, port);
  const permissions = useSyncExternalStore(
    (listener) => controller.subscribeState(listener),
    () => controller.getState().interactions.permissions,
  );
  useEffect(() => controller.subscribeLive(false), [controller]);
  const entry = Object.values(permissions)[0];
  const kind = entry ? gateKind(entry) : 'tool';
  return <StateWord state={kind === 'tool' ? 'permission' : kind} />;
}
