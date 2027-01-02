/**
 * use-quick-add-todo — the Reminders-style "type a title, Enter, task exists"
 * entry of the session panel's Tasks section. Pasting images while typing holds
 * them as pending attachments and uploads them right after the create resolves
 * — the same pending-then-flush shape the edit modal uses for an unsaved todo.
 */
import { useRef, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { uploadAttachment } from '@/lib/api/todos';
import { patchQuickAddDraft, quickAddDraft, useQuickAddDraft } from './quick-add-drafts';
import { useTodosStore } from './use-todos-store';
import { readBase64, rejectFile, type PendingAttachment } from './sidebar/use-task-attachments';

export interface QuickAddTodo {
  draft: string;
  setDraft: (value: string) => void;
  error: string | null;
  adding: boolean;
  saved: boolean;
  pending: PendingAttachment[];
  clearPending: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onPaste: (event: ClipboardEvent) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

const setTitle = (key: string, title: string) => patchQuickAddDraft(key, { title, error: null, requestId: '' });

async function addFile(key: string, file: File): Promise<void> {
  const rejected = rejectFile(file);
  if (rejected !== null) {
    patchQuickAddDraft(key, { error: `Attachment not added. ${rejected}` });
    return;
  }
  const batch = quickAddDraft(key).batch;
  const data = await readBase64(file);
  if (quickAddDraft(key).batch !== batch) return;
  const added = {
    id: crypto.randomUUID(),
    filename: file.name || 'pasted-image.png',
    mimeType: file.type,
    data,
    sizeBytes: file.size,
  };
  patchQuickAddDraft(key, { pending: [...quickAddDraft(key).pending, added] });
}

async function addTask(key: string, port: number, projectId: string): Promise<void> {
  const { pending, created, ...draft } = quickAddDraft(key);
  const title = draft.title.trim();
  const requestId = draft.requestId || crypto.randomUUID();
  patchQuickAddDraft(key, { adding: true, error: null, requestId });
  try {
    const id = created || (await useTodosStore.getState().create(port, { title, requestId }, projectId)).id;
    patchQuickAddDraft(key, { created: id });
    const results = await Promise.allSettled(pending.map(({ id: _, ...file }) => uploadAttachment(port, id, file)));
    const remaining = pending.filter((_, index) => results[index]?.status === 'rejected');
    patchQuickAddDraft(key, { pending: remaining });
    if (remaining.length) {
      patchQuickAddDraft(key, { error: 'Task saved. Press Enter to retry the remaining images.' });
      return;
    }
    patchQuickAddDraft(key, { created: '' });
    setTitle(key, '');
  } catch (err) {
    const reason = err instanceof Error ? `: ${err.message}` : '.';
    patchQuickAddDraft(key, { error: `Couldn’t create the task${reason}` });
  } finally {
    patchQuickAddDraft(key, { adding: false });
  }
}

export function useQuickAddTodo(port: number, projectId: string): QuickAddTodo {
  const key = `${port}:${projectId}`;
  const { title, pending, error, adding, created, batch } = useQuickAddDraft(key);
  const inputRef = useRef<HTMLInputElement>(null);

  const onPaste = (event: ClipboardEvent): void => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    patchQuickAddDraft(key, { error: null });
    for (const file of files) void addFile(key, file);
  };

  const submit = async (): Promise<void> => {
    if (title.trim().length === 0 || adding) return;
    await addTask(key, port, projectId);
    // `disabled` blurred the input during the awaited create — refocus after
    // the re-enable renders, or "Enter, next task" needs a click in between.
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
    if (event.key === 'Escape' && !created && !adding) {
      if (title || pending.length) event.preventDefault();
      patchQuickAddDraft(key, { title: '', error: null, requestId: '', pending: [], batch: batch + 1 });
    }
  };

  const clearPending = () => {
    if (adding) return;
    if (created) {
      patchQuickAddDraft(key, { created: '' });
      setTitle(key, '');
    }
    patchQuickAddDraft(key, { pending: [], batch: batch + 1 });
  };
  return {
    draft: title,
    setDraft: (value) => setTitle(key, value),
    error,
    adding,
    saved: !!created,
    pending,
    clearPending,
    inputRef,
    onPaste,
    onKeyDown,
  };
}
