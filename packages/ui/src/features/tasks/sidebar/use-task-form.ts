/**
 * Form state for the task edit modal.
 *
 * Images pasted into the description queue in `pending` and upload on save, as
 * does every image of a new todo, which has nowhere to upload to before then.
 */
import { useRef, useState, type FormEvent } from 'react';
import { mfToast } from '@/lib/toast';
import type { Todo, TodoPriority, TodoType } from '@/lib/api/todos';
import { statusInput, type TaskState } from '../task-names';
import { deleteTask } from '../delete-task';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { withTypedLabels } from './label-options';
import { ApiRequestError } from '@/lib/api/http';
import { saveTaskEdit } from './save-task-edit';
import { useTaskAttachments } from './use-task-attachments';

interface Options {
  port: number;
  projectId: string;
  todo?: Todo | null;
  deleted?: boolean;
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
  labels,
  assignees: fields.assignees
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean),
  milestone: fields.milestone.trim(),
});

function editedFields(todo: Todo, input: ReturnType<typeof toInput>) {
  const before = toInput(fieldsOf(todo));
  const keys = Object.keys(input) as (keyof typeof input)[];
  const changed = keys.filter((key) => JSON.stringify(input[key]) !== JSON.stringify(before[key]));
  if (changed.includes('status') || changed.includes('resolution')) changed.push('status', 'resolution');
  return Object.fromEntries(changed.map((key) => [key, input[key]]));
}

function useTaskSave({ port, projectId, todo, deleted }: Options) {
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [base, setBase] = useState(todo);
  const [created, setCreated] = useState(false);
  const [missing, setMissing] = useState(false);
  const removed = missing || (!created && !!deleted);
  const attachments = useTaskAttachments(port, base?.id, removed, onMissing);

  function onMissing(error: unknown) {
    if (!(error instanceof ApiRequestError) || error.status !== 404) return false;
    setMissing(true);
    setCreated(false);
    setRequestId(crypto.randomUUID());
    return true;
  }

  async function save(input: ReturnType<typeof toInput>) {
    if (base && !removed) {
      try {
        const updated = await saveTaskEdit(port, base, editedFields(base, input));
        if (updated === null) setMissing(true);
        if (!updated) return false;
        setBase(updated);
        await attachments.save(base.id);
      } catch (error) {
        if (!onMissing(error)) throw error;
        return false;
      }
    } else {
      if (removed && !(await attachments.confirmCopy())) return false;
      const { resolution, ...fields } = input;
      const milestone = input.milestone || undefined;
      const made = await useTodosStore.getState().create(port, { ...fields, milestone, requestId }, projectId);
      if (resolution) {
        const closed = await saveTaskEdit(port, made, { status: 'done', resolution });
        if (!closed) return false;
        setBase(closed);
      } else setBase(made);
      setMissing(false);
      setCreated(true);
      await attachments.save(made.id);
    }
    return true;
  }
  return { save, created, removed, attachments };
}

export function useTaskForm(options: Options) {
  const { todo, allLabels, onClose } = options;
  const [initial] = useState(() => fieldsOf(todo));
  const [fields, setFields] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [unknownLabel, setUnknownLabel] = useState('');
  const labelInput = useRef<HTMLInputElement>(null);
  const { save, created, removed, attachments } = useTaskSave(options);

  function set<K extends keyof TaskFields>(field: K) {
    return (value: TaskFields[K]) => setFields((current) => ({ ...current, [field]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!fields.title.trim() || saving || attachments.uploading || attachments.copying) return;
    const labels = withTypedLabels(fields.labelDraft, allLabels, fields.labelList);
    if (!labels) {
      setUnknownLabel(fields.labelDraft);
      labelInput.current?.focus();
      return;
    }
    setSaving(true);
    try {
      if (await save(toInput(fields, labels))) return onClose();
    } catch (err) {
      console.warn('[tasks] save task failed', err);
      mfToast.error('Couldn’t save the task. Try again.');
    }
    setSaving(false);
  }

  function destroy() {
    if (!todo || saving || removed) return;
    deleteTask(todo);
    onClose();
  }

  const changed = attachments.changed || JSON.stringify(fields) !== JSON.stringify(initial);
  const askLabel = unknownLabel !== '' && unknownLabel === fields.labelDraft;
  return { attachments, created, removed, fields, set, askLabel, labelInput, changed, saving, submit, destroy };
}
