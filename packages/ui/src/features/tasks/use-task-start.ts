import { guardedLocalStorage as storage } from '@/lib/guarded-storage';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { create } from 'zustand';
import type { TaskKey } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getChat } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { joinText } from '../chat/composer/draft-content/draft-rest';
import { readLiveComposerState } from '../chat/composer/read-live-composer-state';

const busy = create<Record<string, boolean>>(() => ({}));
const scope = (key: TaskKey) => JSON.stringify([getActiveDaemon().id, key]);
export function useStartingTask(key: TaskKey) {
  const id = scope(key);
  return busy((s) => !!s[id]);
}

interface Started {
  chatId: string;
  initialMessage?: string;
  images?: File[];
}

type Create = (requestId: string) => Promise<Started | undefined>;

/** A start that never finished keeps its id, so trying again finds the session it may have made. */
async function createOnce(port: number, name: string, create: Create): Promise<Started | undefined> {
  const kept = storage.getItem(name);
  const requestId = kept ?? crypto.randomUUID();
  storage.setItem(name, requestId);
  const made = await create(requestId);
  if (!kept || !made) return made;
  const inUse = (await getChat(port, made.chatId)).claudeSessionId !== undefined;
  if (!inUse) return made;
  storage.removeItem(name);
  return createOnce(port, name, create);
}

export function useTaskStart(port: number) {
  const aui = useAui();
  return useCallback(
    async (key: TaskKey, createSession: Create, update?: () => Promise<void>) => {
      const id = scope(key);
      if (busy.getState()[id]) return;
      busy.setState({ [id]: true });
      let created = false;
      try {
        const name = 'mf-start-task:' + id;
        const result = await createOnce(port, name, createSession);
        if (!result || id !== scope(key)) return;
        created = true;
        const { chatId, initialMessage, images } = result;
        await aui.threads.reload();
        await aui.threads.switchToThread(chatId);
        const typed = readLiveComposerState(aui.composer).text;
        if (initialMessage !== undefined && !typed.endsWith(initialMessage))
          aui.composer.setText(joinText(typed, initialMessage));
        for (const image of images ?? [])
          await aui.composer.addAttachment(image).catch(() => mfToast.error('Couldn’t attach an image'));
        storage.removeItem(name);
        if (id === scope(key)) await update?.().catch(() => mfToast.error('Session opened. Couldn’t update the task.'));
      } catch {
        mfToast.error(created ? 'Session created. Open it from the task.' : 'Couldn’t start a session');
      } finally {
        busy.setState({ [id]: false });
      }
    },
    [aui, port],
  );
}
