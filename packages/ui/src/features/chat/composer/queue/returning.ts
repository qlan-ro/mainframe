import { ownedBack } from './held-row';
import { STORAGE_KEY, useHeldQueue, type HeldMessage } from './held-queue-store';

type StoredFile = NonNullable<NonNullable<HeldMessage['back']>['files']>[number];

export function storeFile(file: File): Promise<StoredFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject(new Error('Cannot read attachment'));
    reader.onload = () =>
      resolve({
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
        data: String(reader.result).split(',')[1]!,
      });
    reader.readAsDataURL(file);
  });
}

export function restoreFile({ name, data, ...options }: StoredFile): File {
  return new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, options);
}

function remove(ids: Set<string>, previous: [string, HeldMessage][]) {
  void useHeldQueue.persist?.rehydrate();
  const byChat = Object.entries(useHeldQueue.getState().byChat)
    .map(([id, rows]) => [id, rows.filter((row) => !ids.has(row.messageId))] as const)
    .filter(([, rows]) => rows.length);
  const restored = Object.fromEntries(byChat);
  for (const [id, row] of previous) restored[id] = [...(restored[id] ?? []), row];
  useHeldQueue.setState({ byChat: restored });
}

export function saveReturning(drafts: [string, HeldMessage][]) {
  const ids = new Set(drafts.map(([, row]) => row.messageId));
  const previous: [string, HeldMessage][] = [];
  const undo = () => remove(ids, previous);
  if (!drafts.length) return () => {};
  void useHeldQueue.persist?.rehydrate();
  const byChat = { ...useHeldQueue.getState().byChat };
  for (const [id, row] of drafts) {
    const rows = byChat[id] ?? [];
    // Only what this window's field holds is in `row` too: another window's rows come back on their own.
    const existing = rows.filter((other) => ownedBack(other) && (other.daemon ?? 'local') === row.daemon);
    if (existing.some((other) => other.back?.state === 'asking')) throw new Error('Already returning');
    for (const old of existing) previous.push([id, old]);
    byChat[id] = [...rows.filter((other) => !existing.includes(other)), row];
  }
  useHeldQueue.setState({ byChat });
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')?.state?.byChat;
    for (const [id, row] of drafts) {
      const copy = stored?.[id]?.find((r: HeldMessage) => r.messageId === row.messageId);
      if (JSON.stringify(copy) !== JSON.stringify(row)) throw new Error('Cannot save drafts');
    }
  } catch {
    undo();
    throw new Error('Cannot save drafts');
  }
  return undo;
}
