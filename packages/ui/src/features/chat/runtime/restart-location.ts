import { workerSessionName } from '@/features/projects/placed-name';
import { workerLabel } from '@/features/projects/placement/worker-client';
import { listedChat } from '@/features/sessions/new-thread/unsent-in-chat';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { botOfChat, useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { parentOfSideChat } from '@/features/side-chat/side-chat-ids';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { isDraftSessionId } from '@/store/layout-persist';
import { useProjectsStore } from '@/store/projects';
import { NO_DRAFT } from '../outbox/outbox';
import type { DraftStash } from './draft-stash';

export function restartLocation(worker: string, chat: string, draft?: DraftStash) {
  const active = worker === getActiveDaemon().id;
  const list = useWorkerSessions.getState().workers[worker];
  const workerName = draft?.parked?.workerLabel ?? workerLabel(worker);
  const suffix = ' on ' + workerInSentence(workerName);
  const controller = active ? chatControllerRegistry.get(chat) : undefined;
  if (isDraftSessionId(chat)) {
    if (chat !== NO_DRAFT && !controller && !listedChat(chat)) return;
    const project = draft?.setup?.projectId;
    const name = (list?.projects ?? (active ? useProjectsStore.getState().projects : [])).find(
      (p) => p.id === project,
    )?.name;
    return 'New session' + (name ? ' in ' + name : '') + suffix;
  }
  const parent =
    (active ? parentOfSideChat(chat) : undefined) ?? list?.items.find((i) => i.custom.sideChatId === chat)?.id;
  const id = parent ?? chat;
  const item = list?.items.find((i) => (i.remoteId ?? i.id) === id);
  const listed = active ? listedChat(id) : undefined;
  const config = active ? chatControllerRegistry.get(id)?.getState().chatConfig : undefined;
  if (!item && !listed && !controller && !draft?.parked && !config) return;
  const name =
    (item && workerSessionName(list, item)) ||
    botOfChat(list, id)?.name ||
    listed?.title ||
    config?.title ||
    draft?.parked?.title ||
    'Untitled session';
  return (parent ? 'the side chat of ' : '') + name + suffix;
}
