import { ownedBack } from './held-row';
import type { DraftStash } from '../../runtime/draft-stash';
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

function restoreFile({ name, data, ...options }: StoredFile): File {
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
    const existing = rows.filter((other) => other.back && other.daemon === row.daemon);
    if (existing.some((other) => !ownedBack(other) || !other.back?.files)) throw new Error('Already returning');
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

export function takeReturning(worker: string, chat: string): DraftStash | undefined {
  const store = useHeldQueue.getState();
  const rows = store.byChat[chat] ?? [];
  const row = rows.find((r) => r.back?.files && !r.back.by && r.daemon === worker);
  if (!row?.back?.files) return;
  const attachments = row.back.files.map(restoreFile);
  const taken = store.takeForField(chat, new Set(), new Set(), row.messageId);
  if (!taken.some((r) => r.messageId === row.messageId)) return;
  return { text: row.content, attachments };
}
