import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftSessionId } from '@/store/layout-persist';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { isDraftOpening } from './draft-opening';
import { getDraftConfig, wasTemporary } from '../runtime/draft-config';
import { useWorkerSessions } from '../runtime/worker-sessions';

export function temporaryAt(chat: string, worker = getActiveDaemon().id): boolean | undefined {
  const active = worker === getActiveDaemon().id;
  if (isDraftSessionId(chat)) {
    const setup = active && getDraftConfig(chat);
    if (setup) return setup.temporary === true;
    return active && !isDraftOpening(chat) ? wasTemporary(chat) : undefined;
  }
  const open = active && chatControllerRegistry.get(chat)?.getState().chatConfig;
  if (open) return open.temporary === true;
  return useWorkerSessions.getState().workers[worker]?.items.find(({ id, remoteId }) => (remoteId ?? id) === chat)
    ?.custom.temporary;
}
