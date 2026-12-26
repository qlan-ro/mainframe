/**
 * Form state for the task edit modal.
 *
 * Images pasted into the description queue in `pending` and upload on save, as
 * does every image of a new todo, which has nowhere to upload to before then.
 */
import { useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { mfToast } from '@/lib/toast';
import { uploadAttachment, type Todo, type TodoPriority, type TodoType } from '@/lib/api/todos';
import { statusInput, type TaskState } from '../task-names';
import { confirmDeleteTask } from '../confirm-delete-task';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { withTypedLabels } from './label-options';
import { readBase64, rejectFile, type PendingAttachment } from './use-task-attachments';

interface Options {
  port: number;
  projectId: string;
  todo?: Todo | null;
  allLabels: readonly string[];
  onClose: () => void;
}

export interface TaskFields {
  title: string;
  body: string;
  status: TaskState;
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
  status: todo?.resolution ?? todo?.status ?? 'open',
  type: todo?.type ?? 'feature',
  priority: todo?.priority ?? 'medium',
  labelList: todo?.labels ?? [],
  labelDraft: '',
  assignees: (todo?.assignees ?? []).join(', '),
  milestone: todo?.milestone ?? '',
  dependencies: todo?.dependencies ?? [],
});

const toInput = ({ labelList, labelDraft: _, ...fields }: TaskFields, labels = labelList) => ({
  ...fields,
  ...statusInput(fields.status),
  title: fields.title.trim(),
  body: fields.body.trim(),
  labels,
  assignees: fields.assignees
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean),
  milestone: fields.milestone.trim(),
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

export function useTaskForm({ port, projectId, todo, allLabels, onClose }: Options) {
  const { create, update, remove } = useTodosStore();
  const [initial] = useState(() => fieldsOf(todo));
  const [fields, setFields] = useState(initial);
  const [requestId] = useState(() => crypto.randomUUID());
  const [created, setCreated] = useState('');
  const [saving, setSaving] = useState(false);
  const [unknownLabel, setUnknownLabel] = useState('');
  const labelInput = useRef<HTMLInputElement>(null);
  const attachments = usePendingAttachments();
  const { pending } = attachments;

  function set<K extends keyof TaskFields>(field: K) {
    return (value: TaskFields[K]) => setFields((current) => ({ ...current, [field]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!fields.title.trim() || saving) return;
    const labels = withTypedLabels(fields.labelDraft, allLabels, fields.labelList);
    if (!labels) {
      setUnknownLabel(fields.labelDraft);
      labelInput.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const input = toInput(fields, labels);
      let id = todo?.id ?? created;
      if (id) await update(port, id, input, projectId);
      else {
        const { resolution: _, ...fieldsToCreate } = input;
        const milestone = input.milestone || undefined;
        id = (await create(port, { ...fieldsToCreate, milestone, requestId }, projectId)).id;
        setCreated(id);
      }
      for (const { id: fileId, ...file } of pending) {
        await uploadAttachment(port, id, file);
        attachments.setPending((files) => files.filter((f) => f.id !== fileId));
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
  const askLabel = unknownLabel !== '' && unknownLabel === fields.labelDraft;
  return { ...attachments, created, fields, set, askLabel, labelInput, changed, saving, submit, destroy };
}
