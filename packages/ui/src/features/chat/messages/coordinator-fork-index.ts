import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

type ReplyForks = Record<string, string[]>;
type WorkerForks = Record<string, ReplyForks>;
type ForkIndex = { workers: Record<string, WorkerForks> };

export const useCoordinatorForkIndex = create<ForkIndex>()(
  persist(() => ({ workers: {} }), { name: 'mf-coordinator-forks', storage: guardedStorage() }),
);

export function recordCoordinatorFork(workerId: string, chatId: string, replyId: string, forkId: string) {
  useCoordinatorForkIndex.setState(({ workers }) => {
    const worker = workers[workerId] ?? {};
    const chat = worker[chatId] ?? {};
    return {
      workers: {
        ...workers,
        [workerId]: { ...worker, [chatId]: { ...chat, [replyId]: [...(chat[replyId] ?? []), forkId] } },
      },
    };
  });
}

export function keptCoordinatorForks(workerId: string): string[] {
  return Object.values(useCoordinatorForkIndex.getState().workers[workerId] ?? {}).flatMap((chat) =>
    Object.values(chat).flat(),
  );
}
