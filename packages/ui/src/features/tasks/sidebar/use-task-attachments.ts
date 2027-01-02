import { useEffect, useState, type ClipboardEvent } from 'react';
import { requestConfirm } from '@/lib/confirm-bridge';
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
  /** A `data:` URL, absent if a saved image could not be read. */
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
  const [loading, setLoading] = useState(!!todoId);
  const [failed, setFailed] = useState(false);

  const [source, setSource] = useState({ port, todoId });
  if (source.port !== port || source.todoId !== todoId) {
    setSource({ port, todoId });
    setLoading(!!todoId);
    setFailed(false);
    setSaved([]);
  }

  useEffect(() => {
    if (!todoId) return;
    let active = true;
    void listAttachments(port, todoId)
      .then((metas) => Promise.all(metas.map((meta) => loadOne(port, todoId, meta))))
      .then((images) => {
        if (!active) return;
        setSaved((added) => [...images.filter((image) => !added.some((a) => a.id === image.id)), ...added]);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [port, todoId]);

  async function send(id: string, file: PendingAttachment) {
    const { filename, mimeType, data, sizeBytes } = file;
    const meta = await uploadAttachment(port, id, { filename, mimeType, data, sizeBytes });
    const uploaded = { ...meta, saved: true, dataSrc: dataUrl(mimeType, data) };
    setSaved((files) => [...files.filter((f) => f.id !== meta.id), uploaded]);
  }
  return { saved, setSaved, send, loading, failed };
}

async function readFile(file: File): Promise<PendingAttachment> {
  const data = await readBase64(file);
  return { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size };
}

function pasteImages(event: ClipboardEvent, queue: (files: File[]) => Promise<void>) {
  const files = Array.from(event.clipboardData.items)
    .filter((item) => item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
  if (!files.length) return;
  event.preventDefault();
  void queue(files);
}

type MissingTask = (error: unknown) => boolean;

function useImageQueue(
  todoId: string | undefined,
  send: ReturnType<typeof useSavedImages>['send'],
  onMissing: MissingTask,
) {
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

  const paste = (event: ClipboardEvent) => pasteImages(event, queue);

  async function add(file: File) {
    if (!todoId) return queue([file]);
    const reason = rejectFile(file);
    setError(reason);
    if (reason) return;
    setUploading(true);
    let image: PendingAttachment | undefined;
    try {
      image = await readFile(file);
      await send(todoId, image);
    } catch (error) {
      if (image && onMissing(error)) {
        const kept = image;
        setPending((files) => [...files, kept]);
      } else mfToast.error('Couldn’t attach the file. Try again.');
    } finally {
      setUploading(false);
    }
  }

  return { pending, setPending, error, uploading: uploading || reading > 0, add, paste };
}

function recovered(files: AttachmentItem[]): PendingAttachment[] {
  return files.flatMap(({ id, filename, dataSrc, sizeBytes, mimeType }) => {
    const data = dataSrc?.split(',')[1];
    return data ? [{ id, filename, data, sizeBytes, mimeType }] : [];
  });
}

function confirmRecovery(failed: boolean, files: AttachmentItem[]) {
  if (!failed && files.every((file) => file.dataSrc)) return true;
  return requestConfirm({
    title: 'Save without missing images?',
    body: 'Some images from the deleted task couldn’t load. Only available images will be copied.',
    confirmLabel: 'Save anyway',
  });
}

export function useTaskAttachments(port: number, todoId: string | undefined, deleted: boolean, onMissing: MissingTask) {
  const [originalId] = useState(todoId);
  const { saved, setSaved, send, loading, failed } = useSavedImages(port, originalId);
  const [removed, setRemoved] = useState<string[]>([]);
  const { pending, setPending, error, uploading, add, paste } = useImageQueue(
    deleted ? undefined : todoId,
    send,
    onMissing,
  );

  function remove(item: AttachmentItem) {
    if (item.saved) setRemoved((prev) => [...prev, item.id]);
    else setPending((prev) => prev.filter((file) => file.id !== item.id));
  }

  async function save(id: string) {
    if (deleted) {
      const copies = recovered(kept);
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

  const kept = saved.filter((file) => !removed.includes(file.id));
  const items = [...kept, ...pending.map((p) => ({ ...p, dataSrc: dataUrl(p.mimeType, p.data), saved: false }))];
  const changed = pending.length + removed.length > 0;
  const confirmCopy = () => confirmRecovery(failed, kept);
  const copying = deleted && loading;
  return { items, uploading, copying, confirmCopy, add, remove, save, changed, error, paste };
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
    return data ? { ...base, dataSrc: dataUrl(meta.mimeType, data) } : base;
  } catch {
    // The tile falls back to a file glyph; the metadata is still worth showing.
    return base;
  }
}
