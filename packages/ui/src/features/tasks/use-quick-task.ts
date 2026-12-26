import { useEffect, useState, type ClipboardEvent } from 'react';
import { mfToast } from '@/lib/toast';
import { uploadAttachment } from '@/lib/api/todos';
import { readBase64, type PendingAttachment } from './sidebar/use-task-attachments';
import { selectProjectTodos, useTodosStore } from './use-todos-store';
import { useTasksModal } from './use-tasks-modal';

const EMPTY = { title: '', body: '' };
const MAX_BYTES = 10 * 1024 * 1024;

interface Options {
  port: number;
  projectId: string | null;
  projectName: string;
  open: boolean;
  onClose: () => void;
}

export function useQuickTask({ port, projectId, projectName, open, onClose }: Options) {
  const create = useTodosStore((s) => s.create);
  const load = useTodosStore((s) => s.load);
  const { todos } = useTodosStore(selectProjectTodos(projectId));
  const [fields, setFields] = useState(EMPTY);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(0);
  const [created, setCreated] = useState<string>();
  const titles = fields.title
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const batch = titles.length > 1;
  const terms = fields.title
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2);
  const matches =
    !batch && terms.length
      ? todos
          .filter((t) => t.status !== 'done' && terms.some((word) => t.title.toLowerCase().includes(word)))
          .slice(0, 2)
      : [];

  useEffect(() => {
    if (open && projectId !== null) void load(port, projectId);
  }, [open, port, projectId, load]);

  function clear() {
    setFields(EMPTY);
    setPending([]);
    setCreated(undefined);
  }

  async function attachPasted(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    setReading((n) => n + 1);
    try {
      for (const file of files) {
        if (file.size > MAX_BYTES) {
          mfToast.error('Choose an image smaller than 10 MB');
          continue;
        }
        const data = await readBase64(file);
        const image = { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size };
        setPending((prev) => [...prev, image]);
      }
    } catch {
      mfToast.error('Couldn’t read this image. Paste it again.');
    } finally {
      setReading((n) => n - 1);
    }
  }

  function show(todoId: string) {
    if (!projectId) return;
    onClose();
    useTasksModal.getState().openEdit({ projectId, todoId });
  }

  const removePending = (id: string) => setPending((prev) => prev.filter((file) => file.id !== id));
  const blocked = batch && (!!fields.body || pending.length > 0);
  async function submit() {
    if (!titles.length || saving || reading || blocked || !projectId) return;
    setSaving(true);
    let id = created;
    try {
      for (const [index, title] of titles.entries()) {
        const input = {
          projectId,
          title,
          body: fields.body.trim() || undefined,
          type: 'feature' as const,
          priority: 'medium' as const,
        };
        id = created ?? (await create(port, input, projectId)).id;
        if (batch) setFields({ ...EMPTY, title: titles.slice(index + 1).join('\n') });
        if (pending.length) setCreated(id);
        for (const { id: fileId, ...file } of pending) {
          await uploadAttachment(port, id, file);
          removePending(fileId);
        }
      }
      const last = id;
      clear();
      onClose();
      mfToast.success(`Added ${titles.length === 1 ? 'a task' : titles.length + ' tasks'} to ${projectName}`, {
        action:
          last && !batch
            ? { label: 'Open', onClick: () => useTasksModal.getState().openEdit({ projectId, todoId: last }) }
            : undefined,
      });
    } catch {
      mfToast.error(
        pending.length && id
          ? 'Task saved. Retry to attach the remaining images.'
          : 'Couldn’t create the task. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  return {
    fields,
    titles,
    batch,
    matches,
    show,
    blocked,
    created,
    clear,
    change: (part: Partial<typeof EMPTY>) => setFields((current) => ({ ...current, ...part })),
    pending,
    removePending,
    attachPasted,
    saving,
    reading,
    changed: !!(fields.title || fields.body || pending.length || reading),
    submit,
  };
}
