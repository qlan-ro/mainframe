import { useContext } from 'react';
import { TaskSessions } from './task-sessions';
import { listChats } from '@/lib/api/chats';
import { guardedLocalStorage as storage } from '@/lib/guarded-storage';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { create } from 'zustand';
import type { TaskKey } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';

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

async function resumeStart(port: number, key: TaskKey, name: string): Promise<Started | undefined> {
  const raw = storage.getItem(name);
  if (!raw) return;
  const previous: string[] = JSON.parse(raw);
  const sessions = await listChats(port);
  const match = sessions.find((chat) => chat.taskKey === key && !previous.includes(chat.id));
  if (match) return { chatId: match.id };
}

export function useTaskStart(port: number) {
  const known = useContext(TaskSessions);
  const aui = useAui();
  return useCallback(
    async (key: TaskKey, createSession: () => Promise<Started | undefined>, update?: () => Promise<void>) => {
      const id = scope(key);
      if (busy.getState()[id]) return;
      busy.setState({ [id]: true });
      let created = false;
      try {
        const name = 'mf-start-task:' + id;
        const recovered = await resumeStart(port, key, name);
        if (id !== scope(key)) return;
        if (!recovered) storage.setItem(name, JSON.stringify(known.get(key) ?? []));
        const result = recovered ?? (await createSession());
        if (!result || id !== scope(key)) return;
        created = true;
        const { chatId, initialMessage, images } = result;
        await aui.threads.reload();
        await aui.threads.switchToThread(chatId);
        if (initialMessage !== undefined) aui.composer.setText(initialMessage);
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
    [aui, known, port],
  );
}
