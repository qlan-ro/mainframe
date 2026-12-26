/**
 * use-quick-add-todo — the Reminders-style "type a title, Enter, task exists"
 * entry, shared by the session panel's Tasks card and the sidebar Tasks list.
 * Pasting images while typing holds them as pending attachments and uploads
 * them right after the create resolves — the same pending-then-flush shape
 * the edit modal uses for an unsaved todo.
 */
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { uploadAttachment } from '@/lib/api/todos';
import { useTodosStore } from './use-todos-store';
import { readBase64, rejectFile, type PendingAttachment } from './sidebar/use-task-attachments';

export interface QuickAddTodo {
  draft: string;
  setDraft: (value: string) => void;
  /** Why the last try failed, until the next one or an edit. */
  error: string | null;
  adding: boolean;
  saved: boolean;
  pending: PendingAttachment[];
  clearPending: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onPaste: (event: ClipboardEvent) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  submit: () => Promise<void>;
}

export function useQuickAddTodo(port: number, projectId: string): QuickAddTodo {
  const create = useTodosStore((s) => s.create);
  const [draft, setDraftText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const request = useRef('');
  const [created, setCreated] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const setDraft = (value: string): void => {
    request.current = '';
    setDraftText(value);
    setError(null);
  };

  const addFile = async (file: File): Promise<void> => {
    const rejected = rejectFile(file);
    if (rejected !== null) {
      setError(`Attachment not added. ${rejected}`);
      return;
    }
    const data = await readBase64(file);
    setPending((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        filename: file.name || 'pasted-image.png',
        mimeType: file.type,
        data,
        sizeBytes: file.size,
      },
    ]);
  };

  const onPaste = (event: ClipboardEvent): void => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) void addFile(file);
  };

  const submit = async (): Promise<void> => {
    const title = draft.trim();
    if (title.length === 0 || adding) return;
    setAdding(true);
    setError(null);
    try {
      request.current ||= crypto.randomUUID();
      const id = created || (await create(port, { title, requestId: request.current }, projectId)).id;
      setCreated(id);
      const results = await Promise.allSettled(pending.map(({ id: _, ...file }) => uploadAttachment(port, id, file)));
      const remaining = pending.filter((_, index) => results[index]?.status === 'rejected');
      setPending(remaining);
      if (remaining.length) {
        setError('Task saved. Press Enter to retry the remaining images.');
        return;
      }
      setCreated('');
      setDraft('');
    } catch (err) {
      setError(`Couldn’t create the task${err instanceof Error ? `: ${err.message}` : '.'}`);
    } finally {
      setAdding(false);
      // `disabled` blurred the input during the awaited create — refocus after
      // the re-enable renders, or "Enter, next task" needs a click in between.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
    if (event.key === 'Escape' && !created) setDraft('');
  };

  const clearPending = () => {
    if (adding) return;
    if (created) {
      setCreated('');
      setDraft('');
    }
    setPending([]);
  };
  return {
    draft,
    setDraft,
    error,
    adding,
    saved: !!created,
    pending,
    clearPending,
    inputRef,
    onPaste,
    onKeyDown,
    submit,
  };
}
