import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { ApiRequestError } from '@/lib/api/http';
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
  vi.resetAllMocks();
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

function open(existing = true, deleted = false) {
  const close = vi.fn();
  render(
    <>
      <ConfirmDialogHost />
      <TaskEditModal
        deleted={deleted}
        port={43216}
        projectId="garden"
        todo={existing ? todo : null}
        allTodos={[todo]}
        allLabels={[]}
        onClose={close}
      />
    </>,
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

it('saves every pasted image without downloading the other pictures again', async () => {
  saved = [meta('seed.png')];
  const close = open();
  await screen.findByText('seed.png');
  paste(image('rose.png'), image('lily.png'));
  await screen.findByText('lily.png');
  await click('save');
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved.map((file) => file.filename)).toEqual(['seed.png', 'rose.png', 'lily.png']);
  expect(api.getAttachment).toHaveBeenCalledOnce();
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
        if (existing) vi.mocked(api.listAttachments).mockRejectedValue(new Error('offline'));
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

it.each(['paste', 'picker'])('recovers a picture-only edit after a 404 from the %s upload', async (source) => {
  const close = open();
  vi.mocked(api.uploadAttachment).mockRejectedValueOnce(new ApiRequestError('Missing', [], 404));
  vi.mocked(api.createTodo).mockResolvedValueOnce({ ...todo, id: 'new' });
  if (source === 'paste') {
    paste(image('rose.png'));
    await screen.findByText('rose.png');
    await click('save');
  } else {
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [image('rose.png')] } });
  }
  expect(await screen.findByText(/was deleted/)).toBeVisible();
  expect(screen.getByText('rose.png')).toBeVisible();
  expect(close).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save as new task' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved.map((file) => file.filename)).toEqual(['rose.png']);
  expect(api.uploadAttachment).toHaveBeenLastCalledWith(43216, 'new', expect.objectContaining({ data: btoa('png') }));
});

it('waits for the saved picture before copying a deleted task', async () => {
  saved = [meta('rose.png')];
  let finish!: (image: Awaited<ReturnType<typeof api.getAttachment>>) => void;
  vi.mocked(api.getAttachment).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const close = open(true, true);
  expect(screen.getByTestId('tasks-edit-save')).toBeDisabled();
  finish({ meta: meta('rose.png'), data: btoa('rose') });
  await screen.findByText('rose.png');
  saved = [];
  await click('save');
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved.map((file) => file.filename)).toEqual(['rose.png']);
  expect(api.uploadAttachment).toHaveBeenCalledWith(43216, todo.id, expect.objectContaining({ data: btoa('rose') }));
});

it.each(['list', 'picture'])('asks before saving without a missing %s and lets the user cancel', async (failed) => {
  saved = [meta('rose.png'), meta('lily.png')];
  if (failed === 'list') vi.mocked(api.listAttachments).mockRejectedValueOnce(new Error('offline'));
  else vi.mocked(api.getAttachment).mockRejectedValueOnce(new Error('offline'));
  const close = open(true, true);
  await waitFor(() => expect(screen.getByTestId('tasks-edit-save')).toBeEnabled());
  saved = [];
  await click('save');
  expect(await screen.findByRole('alertdialog')).toHaveTextContent(/image/i);
  await userEvent.click(screen.getByTestId('confirm-dialog-cancel'));
  expect(api.createTodo).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  await click('save');
  await userEvent.click(await screen.findByTestId('confirm-dialog-confirm'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saved.map((file) => file.filename)).toEqual(failed === 'list' ? [] : ['lily.png']);
});
