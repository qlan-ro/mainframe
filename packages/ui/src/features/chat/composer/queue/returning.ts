import type { DraftStash } from '../../runtime/draft-stash';
import { STORAGE_KEY, useHeldQueue, type HeldMessage } from './held-queue-store';

type StoredFile = NonNullable<HeldMessage['back']>['files'][number];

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

function remove(ids: Set<string>) {
  void useHeldQueue.persist?.rehydrate();
  const byChat = Object.entries(useHeldQueue.getState().byChat)
    .map(([id, rows]) => [id, rows.filter((row) => !ids.has(row.messageId))] as const)
    .filter(([, rows]) => rows.length);
  useHeldQueue.setState({ byChat: Object.fromEntries(byChat) });
}

export function saveReturning(drafts: [string, HeldMessage][]) {
  const ids = new Set(drafts.map(([, row]) => row.messageId));
  const undo = () => remove(ids);
  if (!drafts.length) return () => {};
  void useHeldQueue.persist?.rehydrate();
  const byChat = { ...useHeldQueue.getState().byChat };
  for (const [id, row] of drafts) {
    const rows = byChat[id] ?? [];
    if (rows.some((other) => other.back && other.daemon === row.daemon)) throw new Error('Already returning');
    byChat[id] = [...rows, row];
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
  const row = useHeldQueue.getState().byChat[chat]?.find((r) => r.back && r.daemon === worker);
  if (!row?.back) return;
  const attachments = row.back.files.map(restoreFile);
  remove(new Set([row.messageId]));
  return { text: row.content, attachments };
}
