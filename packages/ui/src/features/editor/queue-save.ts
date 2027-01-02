import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { announceTreeChange } from '@/features/review/use-tree-signals';
import { useEditorStore } from '@/store/editor';

const saves = new Map<string, Promise<string>>();

function sameEditorText(a: string, b: string) {
  return a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n');
}

export function queueSave(key: string, value: string, deleted: boolean, put: (expected?: string) => Promise<void>) {
  const store = useEditorStore.getState();
  const draft = store.getBuffer(key);
  const base = draft?.base;
  const daemon = getActiveDaemon().id;
  async function write(previous?: string) {
    if (getActiveDaemon().id !== daemon) throw new Error('The worker changed.');
    const before = store.getBuffer(key)?.base;
    const followsSave = previous !== undefined && before === previous;
    if (before !== base && !followsSave) throw new Error('File changed on disk');
    await put(deleted && !followsSave ? undefined : before);
    const buffer = store.getBuffer(key);
    if (buffer && buffer.base === before) {
      const matches = buffer.value === value || (buffer.value === draft?.value && sameEditorText(buffer.value, value));
      if (matches) store.setBuffer(key, value, false);
      else if (buffer.dirty) store.rebaseBuffer(key, value);
    }
    announceTreeChange();
    return value;
  }
  const prior = saves.get(key);
  const current = prior ? prior.then(write, () => write()) : write();
  saves.set(key, current);
  return current.finally(() => {
    if (saves.get(key) === current) saves.delete(key);
  });
}
