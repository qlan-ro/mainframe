import { createStore, useStore } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import type { PendingAttachment } from './sidebar/use-task-attachments';

export function emptyDraft() {
  return {
    fields: { title: '', body: '' },
    pending: [] as PendingAttachment[],
    created: undefined as string | undefined,
    project: null as string | null,
    requestId: crypto.randomUUID(),
  };
}
type Draft = ReturnType<typeof emptyDraft>;

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('mf-quick-task', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

function access(db: IDBDatabase, worker: string, value?: Draft) {
  return new Promise<Draft | undefined>((resolve, reject) => {
    const tx = db.transaction('drafts', value ? 'readwrite' : 'readonly');
    const table = tx.objectStore('drafts');
    const request = value ? table.put(value, worker) : table.get(worker);
    tx.oncomplete = () => resolve(value ?? request.result);
    tx.onabort = () => reject(tx.error);
  });
}

function workerDraft(worker: string) {
  const persist = typeof indexedDB !== 'undefined';
  const store = createStore(() => ({ draft: emptyDraft(), ready: !persist, saving: false, reading: 0 }));
  let db: IDBDatabase | undefined;
  let saved = Promise.resolve(true);
  if (persist)
    void database()
      .then(async (connection) => {
        db = connection;
        const draft = await access(db, worker);
        store.setState({ ready: true, draft: draft ?? emptyDraft() });
      })
      .catch(() => mfToast.error('Couldn’t open the saved draft. Restart Mainframe to try again.'));
  function change(part: Partial<Draft>) {
    const draft = { ...store.getState().draft, ...part };
    store.setState({ draft });
    if (db)
      saved = access(db, worker, draft).then(
        () => true,
        () => {
          mfToast.error('Couldn’t save the draft. Keep Mainframe open and check available storage.');
          return false;
        },
      );
    return saved;
  }
  return { store, change, worker };
}

const drafts = new Map<string, ReturnType<typeof workerDraft>>();
export function useQuickDraft() {
  const worker = getActiveDaemon().id;
  const entry = drafts.get(worker) ?? workerDraft(worker);
  drafts.set(worker, entry);
  return { ...entry, ...useStore(entry.store) };
}
