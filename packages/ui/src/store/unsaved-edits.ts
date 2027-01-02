import { onPageGoing } from '@/lib/page-going';
import { mfToast } from '@/lib/toast';
import { CACHE_CAP, useEditorStore, type EditorBufferState } from './editor';

const PREFIX = 'mf:unsaved-edit:';
const WRITE_DELAY_MS = 300;

type Buffers = Map<string, EditorBufferState>;
type StoredEdit = Pick<EditorBufferState, 'value' | 'base'> & { at: number };

function readEdit(storageKey: string): StoredEdit | null {
  try {
    const edit = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<StoredEdit> | null;
    if (typeof edit?.value !== 'string') return null;
    const base = typeof edit.base === 'string' ? edit.base : undefined;
    return { value: edit.value, base, at: Number(edit.at) || 0 };
  } catch (error) {
    console.warn('[editor] could not read an unsaved edit', error);
    return null;
  }
}

/** The newest stored edits, oldest first. The others are dropped from storage. */
function readEdits(): Buffers {
  const stored = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '');
  const keys = stored.filter((key) => key.startsWith(PREFIX));
  const edits = keys.flatMap((key) => {
    const edit = readEdit(key);
    return edit ? [{ key, ...edit }] : [];
  });
  const kept = edits.sort((a, b) => a.at - b.at).slice(-CACHE_CAP);
  const names = new Set(kept.map(({ key }) => key));
  for (const key of keys) if (!names.has(key)) localStorage.removeItem(key);
  return new Map(kept.map(({ key, value, base }) => [key.slice(PREFIX.length), { value, base, dirty: true }]));
}

const notKept = new Set<string>();

function warnNotKept(key: string): void {
  if (notKept.has(key)) return;
  notKept.add(key);
  // A key ends in the file's path, inside a JSON list (`editorBufferKey`).
  const file = /([^/"]+)(?:"\])?$/.exec(key)?.[1] ?? 'a file';
  mfToast.warning(`Your unsaved edit of ${file} won't survive a restart`, {
    description: 'There is no room to keep a copy of it. Save the file to keep your edit.',
  });
}

function writeEdit(key: string, buffer: EditorBufferState | undefined): void {
  if (!buffer?.dirty) {
    localStorage.removeItem(PREFIX + key);
    return;
  }
  const edit: StoredEdit = { value: buffer.value, base: buffer.base, at: Date.now() };
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(edit));
  } catch (error) {
    console.warn('[editor] could not store an unsaved edit', error);
    // An older copy would come back as if it were the last edit.
    localStorage.removeItem(PREFIX + key);
    warnNotKept(key);
  }
}

/** Restores the unsaved file edits of the last run and stores the ones made in this run. */
export function keepUnsavedEdits(): () => void {
  useEditorStore.setState(({ buffers }) => ({ buffers: new Map([...readEdits(), ...buffers]) }));
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const { buffers } = useEditorStore.getState();
    for (const key of changed) writeEdit(key, buffers.get(key));
    changed.clear();
  };
  const unsubscribe = useEditorStore.subscribe(({ buffers }, previous) => {
    if (buffers === previous.buffers) return;
    for (const key of new Set([...buffers.keys(), ...previous.buffers.keys()])) {
      const [now, before] = [buffers.get(key), previous.buffers.get(key)];
      if (now !== before && (now?.dirty || before?.dirty)) changed.add(key);
    }
    if (changed.size > 0) timer ??= setTimeout(flush, WRITE_DELAY_MS);
  });
  const stopSaving = onPageGoing(flush);
  return () => {
    clearTimeout(timer);
    unsubscribe();
    stopSaving();
  };
}
