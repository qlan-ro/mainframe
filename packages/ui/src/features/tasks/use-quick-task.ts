import { useEffect, type ClipboardEvent } from 'react';
import { mfToast } from '@/lib/toast';
import { uploadAttachment } from '@/lib/api/todos';
import { readBase64 } from './sidebar/use-task-attachments';
import { selectProjectTodos, useTodosStore } from './use-todos-store';
import { useTasksModal } from './use-tasks-modal';

import { emptyDraft, type useQuickDraft } from './quick-draft';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
const EMPTY = { title: '', body: '' };
const MAX_BYTES = 10 * 1024 * 1024;

interface Options {
  storage: ReturnType<typeof useQuickDraft>;
  port: number;
  projectId: string | null;
  projectName: string;
  open: boolean;
  onClose: () => void;
}

export function useQuickTask({ storage, port, projectId, projectName, open, onClose }: Options) {
  const create = useTodosStore((s) => s.create);
  const load = useTodosStore((s) => s.load);
  const { todos } = useTodosStore(selectProjectTodos(projectId));
  const {
    store,
    change,
    saving,
    reading,
    draft: { fields, pending, created },
  } = storage;
  const current = () => store.getState().draft;
  const active = () => storage.worker === getActiveDaemon().id;
  const titles = fields.title
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, ''))
    .filter(Boolean);
  const batch = titles.length > 1;
  const terms = fields.title
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2 && !/^(the|and|for|with|from|this|that|are|was|but|not|you|into)$/.test(word));
  const matches =
    !batch && terms.length
      ? todos
          .filter(
            (t) =>
              t.status !== 'done' &&
              new Set(terms.filter((word) => t.title.toLowerCase().includes(word))).size >=
                Math.min(2, new Set(terms).size),
          )
          .slice(0, 2)
      : [];

  useEffect(() => {
    if (open && projectId !== null) void load(port, projectId);
  }, [open, port, projectId, load]);

  function clear() {
    void change(emptyDraft());
  }

  async function attachPasted(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    store.setState({ reading: store.getState().reading + 1 });
    try {
      for (const file of files) {
        if (file.size > MAX_BYTES) {
          mfToast.error('Choose an image smaller than 10 MB');
          continue;
        }
        const data = await readBase64(file);
        const image = { id: crypto.randomUUID(), filename: file.name, mimeType: file.type, data, sizeBytes: file.size };
        void change({ pending: [...current().pending, image], project: current().project ?? projectId });
      }
    } catch {
      mfToast.error('Couldn’t read this image. Paste it again.');
    } finally {
      store.setState({ reading: store.getState().reading - 1 });
    }
  }

  function show(todoId: string) {
    if (!projectId) return;
    onClose();
    useTasksModal.getState().openEdit({ projectId, todoId });
  }

  const removePending = (id: string) => change({ pending: current().pending.filter((file) => file.id !== id) });
  const blocked = batch && (!!fields.body || pending.length > 0);
  async function submit() {
    if (!titles.length || store.getState().saving || reading || blocked || !projectId) return;
    store.setState({ saving: true });
    let id = created;
    try {
      for (const [index, title] of titles.entries()) {
        if (!(await change({ project: projectId })) || !active()) return;
        const input = {
          requestId: current().requestId,
          projectId,
          title,
          body: fields.body.trim() || undefined,
          type: 'feature' as const,
          priority: 'medium' as const,
        };
        id = created ?? (await create(port, input, projectId)).id;
        if (batch)
          await change({
            ...emptyDraft(),
            project: projectId,
            fields: { ...EMPTY, title: titles.slice(index + 1).join('\n') },
          });
        if (pending.length) await change({ created: id });
        for (const { id: fileId, ...file } of pending) {
          if (!active()) return;
          await uploadAttachment(port, id, file);
          await removePending(fileId);
        }
      }
      const last = id;
      clear();
      if (!active()) return;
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
      store.setState({ saving: false });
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
    change: (part: Partial<typeof EMPTY>) => change({ project: projectId, fields: { ...current().fields, ...part } }),
    pending,
    removePending,
    attachPasted,
    saving,
    reading,
    changed: !!(fields.title || fields.body || pending.length || reading),
    submit,
  };
}
