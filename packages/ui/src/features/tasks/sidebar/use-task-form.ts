/**
 * Form state for the task edit modal.
 *
 * Create and edit differ in one place only: a new todo has nowhere to upload
 * attachments to, so they queue in `pending` and flush right after `create`
 * resolves with an id.
 */
import { useState, type ClipboardEvent, type FormEvent } from 'react';
import { mfToast } from '@/lib/toast';
import { uploadAttachment, type Todo, type TodoPriority, type TodoStatus, type TodoType } from '@/lib/api/todos';
import { confirmDeleteTask } from '../confirm-delete-task';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { readBase64, rejectFile, type PendingAttachment } from './use-task-attachments';

interface Options {
  port: number;
  projectId: string;
  todo?: Todo | null;
  onClose: () => void;
}

export interface TaskFields {
  title: string;
  body: string;
  status: TodoStatus;
  type: TodoType;
  priority: TodoPriority;
  labelList: string[];
  /** Text in the label field that is not a label yet. */
  labelDraft: string;
  assignees: string;
  milestone: string;
  dependencies: number[];
}

const fieldsOf = (todo?: Todo | null): TaskFields => ({
  title: todo?.title ?? '',
  body: todo?.body ?? '',
  status: todo?.status ?? 'open',
  type: todo?.type ?? 'feature',
  priority: todo?.priority ?? 'medium',
  labelList: todo?.labels ?? [],
  labelDraft: '',
  assignees: (todo?.assignees ?? []).join(', '),
  milestone: todo?.milestone ?? '',
  dependencies: todo?.dependencies ?? [],
});

const toInput = ({ labelList, labelDraft: _, ...fields }: TaskFields) => ({
  ...fields,
  title: fields.title.trim(),
  body: fields.body.trim(),
  labels: labelList,
  assignees: fields.assignees
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean),
  milestone: fields.milestone.trim() || undefined,
});

/** Images waiting for the task they belong to, and why the last one was refused. */
function usePendingAttachments() {
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [attachErr, setAttachErr] = useState<string | null>(null);

  async function attachPasted(e: ClipboardEvent) {
    const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const file = item.getAsFile();
    if (!file) return;
    const reason = rejectFile(file);
    if (reason) {
      setAttachErr(reason);
      return;
    }
    const data = await readBase64(file);
    setPending((prev) => [
      ...prev,
      { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size },
    ]);
  }

  return { pending, setPending, attachErr, setAttachErr, attachPasted };
}

export function useTaskForm({ port, projectId, todo, onClose }: Options) {
  const { create, update, remove } = useTodosStore();
  const [initial] = useState(() => fieldsOf(todo));
  const [fields, setFields] = useState(initial);
  const [saving, setSaving] = useState(false);
  const attachments = usePendingAttachments();
  const { pending } = attachments;

  function set<K extends keyof TaskFields>(field: K) {
    return (value: TaskFields[K]) => setFields((current) => ({ ...current, [field]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!fields.title.trim() || saving) return;
    setSaving(true);
    try {
      if (todo) {
        await update(port, todo.id, toInput(fields), projectId);
      } else {
        const created = await create(port, toInput(fields), projectId);
        await Promise.all(pending.map(({ id: _, ...file }) => uploadAttachment(port, created.id, file)));
      }
      onClose();
    } catch (err) {
      console.warn('[tasks] save task failed', err);
      mfToast.error('Failed to save task');
      setSaving(false);
    }
  }

  async function destroy() {
    if (!todo || !(await confirmDeleteTask(todo))) return;
    await remove(port, todo.id, projectId);
    onClose();
  }

  const changed = pending.length > 0 || JSON.stringify(fields) !== JSON.stringify(initial);
  return { ...attachments, fields, set, changed, saving, submit, destroy };
}
