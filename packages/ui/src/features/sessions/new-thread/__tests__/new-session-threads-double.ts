export const DRAFT_ID = '__LOCALID_1';
export const SOURCE_THREAD_ID = 'chat-7';

export interface ThreadsDouble {
  selectExistingThread: () => void;
  getState: () => { mainThreadId: string | null; newThreadId: string | null };
  switchToNewThread: () => void | Promise<void>;
}

export function createThreadsDouble(kind: 'boot' | 'empty'): ThreadsDouble {
  let mainThreadId: string | null = SOURCE_THREAD_ID;
  let settled = kind === 'boot';

  return {
    selectExistingThread: () => {
      mainThreadId = SOURCE_THREAD_ID;
    },
    getState: () => ({ mainThreadId, newThreadId: settled ? DRAFT_ID : null }),
    switchToNewThread: () => {
      mainThreadId = DRAFT_ID;
      if (kind === 'boot') {
        settled = true;
        return;
      }
      // Empty slot: switchToNewThread's own await resolves fast, but the slot
      // stays unobservable (newThreadId null) until a later macrotask.
      return Promise.resolve().then(() => {
        setTimeout(() => {
          settled = true;
        }, 0);
      });
    },
  };
}
