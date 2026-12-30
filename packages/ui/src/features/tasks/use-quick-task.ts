import { useEffect, type ClipboardEvent } from 'react';
import { mfToast } from '@/lib/toast';
import { uploadAttachment, type Todo } from '@/lib/api/todos';
import { readBase64 } from './sidebar/use-task-attachments';
import { projectTodosKey, selectProjectTodos, useTodosStore } from './use-todos-store';
import { useTasksModal } from './use-tasks-modal';
import { plainLines } from './quick-lines';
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

function suggestions(fields: typeof EMPTY, todos: readonly Todo[]) {
  const titles = plainLines(fields.title);
  const batch = fields.title.includes('\n');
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

  return { titles, batch, matches };
}
async function attachPasted({ storage, projectId }: Options, e: ClipboardEvent) {
  const { store, change } = storage;
  const current = () => store.getState().draft;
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

async function createLine(port: number, projectId: string, title: string, body: string, requestId: string) {
  const task = await useTodosStore
    .getState()
    .create(
      port,
      { projectId, title, requestId, body: body.trim() || undefined, type: 'feature', priority: 'medium' },
      projectId,
    );
  return task;
}

function saveTask({ storage, port, projectId, projectName, onClose }: Options, titles: string[], blocked: boolean) {
  const {
    change,
    store,
    draft: { fields, created, pending },
  } = storage;
  const batch = titles.length > 1;
  const active = () => storage.worker === getActiveDaemon().id;
  const current = () => store.getState().draft;
  return async function submit() {
    if (!titles.length || store.getState().saving || store.getState().reading || blocked || !projectId) return;
    store.setState({ saving: true });
    const known = useTodosStore.getState().entries[projectTodosKey(projectId)]?.todos;
    const kept = created ? { id: created, number: known?.find((t) => t.id === created)?.number } : undefined;
    let task: { id: string; number?: number } | undefined = kept;
    try {
      for (const [index, title] of titles.entries()) {
        await change({ project: projectId });
        if (!active()) return;
        task = kept ?? (await createLine(port, projectId, title, fields.body, current().requestId));
        const { id } = task;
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
          await change({ pending: current().pending.filter((f) => f.id !== fileId) });
        }
      }
      const last = task?.id;
      await change(emptyDraft());
      if (!active()) return;
      onClose();
      const what = batch ? `${titles.length} tasks` : task?.number ? `Task #${task.number}` : 'Task';
      mfToast.success(`${what} added to ${projectName}`, {
        action:
          last && !batch
            ? { label: 'Open', onClick: () => useTasksModal.getState().openEdit({ projectId, todoId: last }) }
            : undefined,
      });
    } catch {
      mfToast.error(
        pending.length && task
          ? 'Task saved. Retry to attach the remaining images.'
          : 'Couldn’t create the task. Try again.',
      );
    } finally {
      store.setState({ saving: false });
    }
  };
}
export function useQuickTask(options: Options) {
  const { storage, port, projectId, open, onClose } = options;
  const {
    store,
    change,
    saving,
    reading,
    draft: { fields, pending, created },
  } = storage;
  const load = useTodosStore((s) => s.load);
  const { todos } = useTodosStore(selectProjectTodos(projectId));
  const { titles, batch, matches } = suggestions(fields, todos);
  const current = () => store.getState().draft;
  useEffect(() => {
    if (open && projectId !== null) void load(port, projectId);
  }, [open, port, projectId, load]);

  function clear() {
    void change(emptyDraft());
  }

  function show(todoId: string) {
    if (!projectId) return;
    onClose();
    useTasksModal.getState().openEdit({ projectId, todoId });
  }

  const removePending = (id: string) => change({ pending: current().pending.filter((file) => file.id !== id) });
  const blocked = batch && (!!fields.body || pending.length > 0);
  return {
    fields,
    titles,
    batch,
    matches,
    show,
    blocked,
    created,
    clear,
    change: (part: Partial<typeof EMPTY>) =>
      storage.type({ project: projectId, fields: { ...current().fields, ...part } }),
    pending,
    removePending,
    attachPasted: (event: ClipboardEvent) => attachPasted(options, event),
    saving,
    reading,
    changed: !!(fields.title || fields.body || pending.length || reading),
    submit: saveTask(options, titles, blocked),
  };
}
