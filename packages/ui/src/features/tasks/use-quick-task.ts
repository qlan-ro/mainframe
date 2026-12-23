import { useEffect, useState, type ClipboardEvent } from 'react';
import { mfToast } from '@/lib/toast';
import type { TodoPriority, TodoType } from '@/lib/api/todos';
import { readBase64, type PendingAttachment } from './sidebar/use-task-attachments';
import { useTodosStore } from './use-todos-store';

export type QuickType = Extract<TodoType, 'feature' | 'bug'>;
// Critical is intentionally excluded from the fast-capture path (finding 9.16).
export type QuickPriority = Exclude<TodoPriority, 'critical'>;

interface QuickFields {
  type: QuickType;
  title: string;
  body: string;
  priority: QuickPriority;
}

const EMPTY: QuickFields = { type: 'feature', title: '', body: '', priority: 'medium' };
const MAX_BYTES = 10 * 1024 * 1024;

interface Options {
  port: number;
  projectId: string | null;
  /** Drives the per-open reset: the draft must not survive a close. */
  open: boolean;
  onClose: () => void;
}

/** The quick-add draft: its fields, its pasted images and the save. */
export function useQuickTask({ port, projectId, open, onClose }: Options) {
  const create = useTodosStore((s) => s.create);
  const load = useTodosStore((s) => s.load);
  const [fields, setFields] = useState(EMPTY);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [saving, setSaving] = useState(false);

  // Refetch on every open. The store has no WS event (single-window
  // refetch-on-mutation), so a change made outside this window — agent
  // sessions, another window, direct DB writes — would otherwise go unseen.
  useEffect(() => {
    if (open && projectId !== null) void load(port, projectId);
  }, [open, port, projectId, load]);

  useEffect(() => {
    if (!open) return;
    setFields(EMPTY);
    setPending([]);
    setSaving(false);
  }, [open]);

  async function attachPasted(e: ClipboardEvent) {
    const file = Array.from(e.clipboardData.items)
      .find((i) => i.type.startsWith('image/'))
      ?.getAsFile();
    if (!file) return;
    e.preventDefault();
    if (file.size > MAX_BYTES) return;
    const data = await readBase64(file);
    const image = { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size };
    setPending((prev) => [...prev, image]);
  }

  async function submit() {
    const title = fields.title.trim();
    if (!title || saving || projectId === null) return;
    setSaving(true);
    try {
      const { type, priority } = fields;
      const input = { projectId, title, body: fields.body.trim() || undefined, type, priority };
      const created = await create(port, input, projectId);
      if (pending.length > 0) {
        const { uploadAttachment } = await import('@/lib/api/todos');
        await Promise.all(pending.map(({ id: _, ...file }) => uploadAttachment(port, created.id, file)));
      }
      onClose();
    } catch (err) {
      console.warn('[tasks] create task failed', err);
      mfToast.error('Failed to create task');
      setSaving(false);
    }
  }

  return {
    fields,
    change: (part: Partial<QuickFields>) => setFields((current) => ({ ...current, ...part })),
    pending,
    removePending: (id: string) => setPending((prev) => prev.filter((file) => file.id !== id)),
    attachPasted,
    saving,
    changed: pending.length > 0 || JSON.stringify(fields) !== JSON.stringify(EMPTY),
    submit,
  };
}
