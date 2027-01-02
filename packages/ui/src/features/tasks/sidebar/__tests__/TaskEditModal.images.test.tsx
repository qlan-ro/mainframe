import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import * as api from '@/lib/api/todos';
import { TaskEditModal } from '../TaskEditModal';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  updateTodo: vi.fn(),
  createTodo: vi.fn(),
  listAttachments: vi.fn(),
  getAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  uploadAttachment: vi.fn(),
}));

const todo: api.Todo = {
  id: 't',
  number: 1,
  project_id: 'garden',
  title: 'Plant flowers',
  body: 'Water daily',
  status: 'open',
  priority: 'medium',
  type: 'feature',
  labels: [],
  assignees: [],
  dependencies: [],
  created_at: '2026-02-01',
  updated_at: '2026-02-01',
  order_index: 0,
};
const image = (name: string) => new File(['png'], name, { type: 'image/png' });
const meta = (filename: string) => ({
  id: filename,
  filename,
  mimeType: 'image/png',
  sizeBytes: 3,
  createdAt: '2026-02-01',
});
let saved: api.AttachmentMeta[];

beforeEach(() => {
  vi.clearAllMocks();
  saved = [];
  vi.mocked(api.listTodos).mockResolvedValue([todo]);
  vi.mocked(api.updateTodo).mockResolvedValue(todo);
  vi.mocked(api.createTodo).mockResolvedValue(todo);
  vi.mocked(api.listAttachments).mockImplementation(async () => [...saved]);
  vi.mocked(api.getAttachment).mockImplementation(async (_, __, id) => ({ data: btoa('png'), meta: meta(id) }));
  vi.mocked(api.deleteAttachment).mockImplementation(async (_, __, id) => {
    saved = saved.filter((file) => file.id !== id);
  });
  vi.mocked(api.uploadAttachment).mockImplementation(async (_, __, file) => {
    const next = meta(file.filename);
    saved.push(next);
    return next;
  });
});

function open(existing = true) {
  const close = vi.fn();
  render(
    <TaskEditModal
      port={43216}
      projectId="garden"
      todo={existing ? todo : null}
      allTodos={[todo]}
      allLabels={[]}
      onClose={close}
    />,
  );
  if (!existing) fireEvent.change(screen.getByTestId('tasks-edit-title'), { target: { value: todo.title } });
  return close;
}
const body = () => screen.getByTestId('tasks-edit-body');
const click = (action: string) => userEvent.click(screen.getByTestId('tasks-edit-' + action));
function paste(...files: File[]) {
  fireEvent.paste(body(), {
    clipboardData: { items: files.map((file) => ({ type: file.type, getAsFile: () => file })) },
  });
}

it.each(['save', 'cancel'])('defers removing a saved picture until the user chooses %s', async (action) => {
  saved = [meta('rose.png')];
  const close = open();
  await userEvent.click(await screen.findByRole('button', { name: 'Remove rose.png' }));
  expect(screen.queryByText('rose.png')).toBeNull();
  expect(saved).toHaveLength(1);
  await click(action);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved).toHaveLength(action === 'save' ? 0 : 1);
});

it('locks the fields while saving a new task', async () => {
  let finish!: (todo: api.Todo) => void;
  vi.mocked(api.createTodo).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const close = open(false);
  await click('save');
  expect(screen.getByTestId('tasks-edit-title')).toBeDisabled();
  expect(body()).toBeDisabled();
  expect(screen.getByTestId('tasks-attach-add')).toBeDisabled();
  finish(todo);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it('saves every image from one paste', async () => {
  const close = open();
  paste(image('rose.png'), image('lily.png'));
  await screen.findByText('lily.png');
  await click('save');
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved.map((file) => file.filename)).toEqual(['rose.png', 'lily.png']);
});

it('clears the size warning when the next paste succeeds', async () => {
  open();
  const large = image('large.png');
  Object.defineProperty(large, 'size', { value: 11 * 1024 * 1024 });
  paste(large);
  expect(screen.getByText(/10 MB/)).toBeVisible();
  paste(image('rose.png'));
  await screen.findByText('rose.png');
  expect(screen.queryByText(/10 MB/)).toBeNull();
});

it.each([true, false])(
  'keeps the saved picture beside a failed upload and retries only the failure, existing = %s',
  async (existing) => {
    const close = open(existing);
    paste(image('rose.png'));
    await screen.findByText('rose.png');
    paste(image('lily.png'));
    await screen.findByText('lily.png');
    vi.mocked(api.uploadAttachment)
      .mockImplementationOnce(async () => {
        if (existing) vi.mocked(api.listAttachments).mockRejectedValueOnce(new Error('offline'));
        saved.push(meta('rose.png'));
        return saved[0]!;
      })
      .mockRejectedValueOnce(new Error('offline'));
    await click('save');
    await waitFor(() => expect(screen.getByTestId('tasks-edit-save')).toBeEnabled());
    expect(saved).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'View rose.png' })).toBeVisible();
    expect(screen.getByText('lily.png')).toBeVisible();
    await click('save');
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(saved.map((file) => file.filename)).toEqual(['rose.png', 'lily.png']);
  },
);
