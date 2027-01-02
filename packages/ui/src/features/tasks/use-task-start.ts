import { guardedLocalStorage as storage } from '@/lib/guarded-storage';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { create } from 'zustand';
import type { TaskKey } from '@qlan-ro/mainframe-types';
import { watchPlace } from '../sessions/new-thread/draft-place';
import { takeTurn, watchTurn } from '../sessions/navigation-turn';
import { useCloudAccount } from '../cloud/account';
import { cloudId, watchOwner } from '../chat/outbox/scope';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getChat } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { joinText } from '../chat/composer/draft-content/draft-rest';
import { readLiveComposerState } from '../chat/composer/read-live-composer-state';

const useBusyTasks = create<Record<string, boolean>>(() => ({}));
const scope = (key: TaskKey, account: string | undefined) => JSON.stringify([getActiveDaemon().id, key, account]);
export function useStartingTask(key: TaskKey) {
  const account = useCloudAccount((s) => s.account?.profile.id);
  const id = scope(key, account);
  return useBusyTasks((s) => !!s[id]);
}

interface Started {
  chatId: string;
  initialMessage?: string;
  images?: File[];
}

type Create = (requestId: string, current: () => boolean) => Promise<Started | undefined>;

/** A start that never finished keeps its id, so trying again finds the session it may have made. */
async function createOnce(
  port: number,
  name: string,
  create: Create,
  current: () => boolean,
): Promise<Started | undefined> {
  const kept = storage.getItem(name);
  const requestId = kept ?? crypto.randomUUID();
  storage.setItem(name, requestId);
  const made = await create(requestId, current);
  if (!current()) return;
  if (!kept || !made) return made;
  const inUse = (await getChat(port, made.chatId)).claudeSessionId !== undefined;
  if (!current()) return;
  if (!inUse) return made;
  storage.removeItem(name);
  return createOnce(port, name, create, current);
}

export function useTaskStart(port: number) {
  const aui = useAui();
  return useCallback(
    async (key: TaskKey, createSession: Create) => {
      const id = scope(key, cloudId());
      if (useBusyTasks.getState()[id]) return;
      useBusyTasks.setState({ [id]: true });
      let created = false;
      try {
        const sameWorker = watchOwner();
        const owner = () => sameWorker() && scope(key, cloudId()) === id;
        const turn = watchTurn();
        const main = () =>
          aui.threads.__internal_getAssistantRuntime?.()?.threads.getState().mainThreadId ??
          aui.threads.getState().mainThreadId;
        const origin = main();
        const same = watchPlace(origin);
        const current = () => owner() && turn() && origin === main() && same();
        const name = 'mf-start-task:' + id;
        const result = await createOnce(port, name, createSession, current);
        if (!result || !current()) return;
        created = true;
        const { chatId, initialMessage, images } = result;
        await aui.threads.reload();
        if (!current()) return;
        takeTurn();
        await aui.threads.switchToThread(chatId);
        const opened = () =>
          owner() &&
          (main() === chatId ||
            aui.threads.getState().threadItems.some((item) => item.id === main() && item.remoteId === chatId));
        if (!opened()) return;
        const typed = readLiveComposerState(aui.composer).text;
        if (initialMessage !== undefined && !typed.endsWith(initialMessage))
          aui.composer.setText(joinText(typed, initialMessage));
        for (const image of images ?? []) {
          if (!opened()) return;
          await aui.composer.addAttachment(image).catch(() => mfToast.error('Couldn’t attach an image'));
        }
        if (!opened()) return;
        storage.removeItem(name);
        return true;
      } catch {
        mfToast.error(created ? 'Session created. Open it from the task.' : 'Couldn’t start a session');
      } finally {
        useBusyTasks.setState({ [id]: false });
      }
    },
    [aui, port],
  );
}
