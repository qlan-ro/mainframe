import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { mfToast } from '@/lib/toast';
import {
  deleteAttachment,
  getAttachment,
  listAttachments,
  uploadAttachment,
  type AttachmentMeta,
} from '@/lib/api/todos';

export interface PendingAttachment {
  id: string;
  filename: string;
  mimeType: string;
  data: string;
  sizeBytes: number;
}

/** One tile in the grid, whether it lives on the daemon yet or not. */
export interface AttachmentItem {
  id: string;
  filename: string;
  mimeType: string;
  /** A `data:` URL, absent while a saved attachment's body is still loading. */
  dataSrc?: string;
  saved: boolean;
  sizeBytes: number;
}

const IMAGE_MIME = /^image\/(jpeg|png|gif|webp)$/;
export const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp';
const MAX_BYTES = 10 * 1024 * 1024;

export function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Couldn’t read the file'));
    reader.readAsDataURL(file);
  });
}

export function rejectFile(file: File): string | null {
  if (!IMAGE_MIME.test(file.type)) return 'Only image files are supported (JPEG, PNG, GIF, WebP).';
  if (file.size > MAX_BYTES) return 'Image must be under 10 MB.';
  return null;
}

function dataUrl(mimeType: string, data: string): string {
  return `data:${mimeType};base64,${data}`;
}

export function useSavedImages(port: number, todoId?: string) {
  const [saved, setSaved] = useState<AttachmentItem[]>([]);
  const version = useRef(0);
  const refresh = useCallback(
    (id: string, uploaded?: AttachmentItem) => {
      const turn = ++version.current;
      return listAttachments(port, id)
        .then((metas) =>
          Promise.all(metas.map((meta) => (meta.id === uploaded?.id ? uploaded : loadOne(port, id, meta)))),
        )
        .then((images) => {
          if (turn === version.current) setSaved(images);
        })
        .catch((err: unknown) => {
          if (uploaded && turn === version.current) setSaved((images) => [...images, uploaded]);
          console.warn('[tasks] load attachments failed', err);
        });
    },
    [port],
  );

  useEffect(() => {
    if (todoId) void refresh(todoId);
  }, [todoId, refresh]);

  async function send(id: string, file: PendingAttachment) {
    const { filename, mimeType, data, sizeBytes } = file;
    const meta = await uploadAttachment(port, id, { filename, mimeType, data, sizeBytes });
    await refresh(id, { ...meta, saved: true, dataSrc: dataUrl(file.mimeType, file.data) });
  }
  return { saved, setSaved, send };
}

async function readFile(file: File): Promise<PendingAttachment> {
  const data = await readBase64(file);
  return { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size };
}

function useImageQueue(todoId: string | undefined, send: ReturnType<typeof useSavedImages>['send']) {
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(0);

  async function queue(files: File[]) {
    const rejected = files.map(rejectFile);
    setError(rejected.find(Boolean) ?? null);
    setReading((n) => n + 1);
    try {
      const images = await Promise.all(files.filter((_, i) => !rejected[i]).map(readFile));
      setPending((prev) => [...prev, ...images]);
    } catch {
      setError('Couldn’t read the image. Try again.');
    } finally {
      setReading((n) => n - 1);
    }
  }

  function paste(event: ClipboardEvent) {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (!files.length) return;
    event.preventDefault();
    void queue(files);
  }

  async function add(file: File) {
    if (!todoId) return queue([file]);
    const reason = rejectFile(file);
    setError(reason);
    if (reason) return;
    setUploading(true);
    try {
      await send(todoId, await readFile(file));
    } catch {
      mfToast.error('Couldn’t attach the file. Try again.');
    } finally {
      setUploading(false);
    }
  }

  return { pending, setPending, error, uploading: uploading || reading > 0, add, paste };
}

function recovered(files: AttachmentItem[], removed: string[]): PendingAttachment[] {
  return files.flatMap(({ id, filename, dataSrc, sizeBytes, mimeType }) => {
    const data = dataSrc?.split(',')[1];
    return data && !removed.includes(id) ? [{ id, filename, data, sizeBytes, mimeType }] : [];
  });
}

export function useTaskAttachments(port: number, todoId?: string, deleted = false) {
  const { saved, setSaved, send } = useSavedImages(port, todoId);
  const [removed, setRemoved] = useState<string[]>([]);
  const { pending, setPending, error, uploading, add, paste } = useImageQueue(deleted ? undefined : todoId, send);

  function remove(item: AttachmentItem) {
    if (item.saved) setRemoved((prev) => [...prev, item.id]);
    else setPending((prev) => prev.filter((file) => file.id !== item.id));
  }

  async function save(id: string) {
    if (deleted) {
      const copies = recovered(saved, removed);
      setRemoved([]);
      setSaved([]);
      setPending((prev) => [...copies, ...prev]);
      await upload(id, [...copies, ...pending]);
      return;
    }
    await upload(id, pending);
    for (const fileId of removed) {
      await deleteAttachment(port, id, fileId);
      setSaved((files) => files.filter((file) => file.id !== fileId));
      setRemoved((ids) => ids.filter((value) => value !== fileId));
    }
  }

  async function upload(id: string, files: PendingAttachment[]) {
    for (const file of files) {
      await send(id, file);
      setPending((files) => files.filter((f) => f.id !== file.id));
    }
  }

  const items = [
    ...saved.filter((file) => !removed.includes(file.id)),
    ...pending.map((p) => ({ ...p, dataSrc: dataUrl(p.mimeType, p.data), saved: false })),
  ];
  const changed = pending.length + removed.length > 0;
  return { items, uploading, add, remove, save, changed, error, paste };
}

async function loadOne(port: number, todoId: string, meta: AttachmentMeta): Promise<AttachmentItem> {
  const base = {
    id: meta.id,
    filename: meta.filename,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    saved: true,
  };
  try {
    const { data } = await getAttachment(port, todoId, meta.id);
    return { ...base, dataSrc: dataUrl(meta.mimeType, data) };
  } catch {
    // The tile falls back to a file glyph; the metadata is still worth showing.
    return base;
  }
}
