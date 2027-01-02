import { createStore, useStore } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { onPageGoing } from '@/lib/page-going';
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
  let pause: ReturnType<typeof setTimeout> | undefined;
  if (persist)
    void database()
      .then(async (connection) => {
        const draft = await access(connection, worker);
        db = connection;
        store.setState({ ready: true, draft: draft ?? emptyDraft() });
      })
      .catch(() => {
        store.setState({ ready: true });
        mfToast.error('Couldn’t open your saved draft. What you write now is kept until you quit Mainframe.');
      });
  function save() {
    clearTimeout(pause);
    pause = undefined;
    if (db)
      saved = access(db, worker, store.getState().draft).then(
        () => true,
        () => {
          mfToast.error('Couldn’t save the draft. Keep Mainframe open and check available storage.');
          return false;
        },
      );
    return saved;
  }
  const show = (part: Partial<Draft>) => store.setState({ draft: { ...store.getState().draft, ...part } });
  function change(part: Partial<Draft>) {
    show(part);
    return save();
  }
  /** A save writes the images too, so it waits for a pause in the typing. */
  function type(part: Partial<Draft>) {
    show(part);
    clearTimeout(pause);
    pause = setTimeout(() => void save(), 400);
  }
  onPageGoing(() => {
    if (pause !== undefined) void save();
  });
  return { store, change, type, worker };
}

const drafts = new Map<string, ReturnType<typeof workerDraft>>();
export function useQuickDraft() {
  const worker = getActiveDaemon().id;
  const entry = drafts.get(worker) ?? workerDraft(worker);
  drafts.set(worker, entry);
  return { ...entry, ...useStore(entry.store) };
}
