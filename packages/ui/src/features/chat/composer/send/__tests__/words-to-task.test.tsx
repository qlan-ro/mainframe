/** ⌘⇧T on words selected in the message: they become a task, and no word is lost on the way. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Harness } from '../../__tests__/composer-field-harness';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { $getRoot, $isTextNode } from 'lexical';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { shortcutAction } from '@/features/shortcuts/action-store';
import {
  FIELD_MODES,
  editorOf,
  fieldText,
  findField,
  replaceText,
  setFieldMode,
  typeInto,
} from '../../__tests__/composer-field-driver';

const api = vi.hoisted(() => ({ createTodo: vi.fn(), deleteTodo: vi.fn(), listTodos: vi.fn() }));
vi.mock('@/lib/api/todos', () => api);

const TEXT = 'Round the totals. sign-in is slow';
const WORDS = 'sign-in is slow';
let saved: { resolve: (task: object) => void; reject: (error: Error) => void };

beforeEach(() => {
  vi.clearAllMocks();
  api.listTodos.mockResolvedValue([]);
  api.deleteTodo.mockResolvedValue(undefined);
  api.createTodo.mockImplementation(
    (_port, input) =>
      new Promise((resolve, reject) => {
        saved = { resolve: (task) => resolve({ ...input, ...task }), reject };
      }),
  );
});
afterEach(() => {
  act(() => void toast.dismiss());
  setFieldMode('textarea');
});

function select(field: HTMLElement, from: number, to: number) {
  act(() => field.focus());
  const editor = editorOf(field);
  if (!editor) return (field as HTMLTextAreaElement).setSelectionRange(from, to);
  act(() =>
    editor.update(
      () => {
        const text = $getRoot().getFirstDescendant();
        if ($isTextNode(text)) text.select(from, to);
      },
      { discrete: true },
    ),
  );
}

async function pressOnWords(mode: (typeof FIELD_MODES)[number]) {
  setFieldMode(mode);
  render(
    <DaemonPortProvider port={1}>
      <Harness />
      <Toaster />
    </DaemonPortProvider>,
  );
  const field = await findField();
  typeInto(field, TEXT);
  expect(shortcutAction('app.quick-task')).toBeNull();
  select(field, TEXT.indexOf(WORDS), TEXT.length);
  act(() => shortcutAction('app.quick-task')!(0));
  await waitFor(() => expect(api.createTodo).toHaveBeenCalled());
  expect(fieldText(field)).toBe(TEXT);
  return field;
}

it.each(FIELD_MODES)('the words leave the message once saved, and Undo brings them back (%s)', async (mode) => {
  const field = await pressOnWords(mode);
  expect(api.createTodo.mock.calls[0]![1]).toMatchObject({ projectId: 'proj-1', title: 'Sign-in is slow' });
  await act(async () => saved.resolve({ id: 't', number: mode.length }));
  expect(await screen.findByText(`Saved as task #${mode.length}`)).toBeInTheDocument();
  expect(fieldText(field)).toBe('Round the totals.');

  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(fieldText(field)).toBe(TEXT));
  expect(api.deleteTodo).toHaveBeenCalledExactlyOnceWith(1, 't');
});

it('keeps the message as it is when the task is not saved, and what was written meanwhile when it is', async () => {
  const field = await pressOnWords('textarea');
  await act(async () => saved.reject(new Error('Offline')));
  expect(await screen.findByText('Couldn’t save the task')).toBeInTheDocument();
  expect(fieldText(field)).toBe(TEXT);

  select(field, TEXT.indexOf(WORDS), TEXT.length);
  act(() => shortcutAction('app.quick-task')!(0));
  await waitFor(() => expect(api.createTodo).toHaveBeenCalledTimes(2));
  replaceText(field, 'Something else entirely, written meanwhile');
  await act(async () => saved.resolve({ id: 't', number: 41 }));
  expect(await screen.findByText('Saved as task #41')).toBeInTheDocument();
  expect(fieldText(field)).toBe('Something else entirely, written meanwhile');
});
