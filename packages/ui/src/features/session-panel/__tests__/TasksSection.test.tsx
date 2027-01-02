/** The project's active tasks, over the real task stores: the list, and the row that adds to it. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Todo } from '@/lib/api/todos';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  projectId: 'proj-1' as string | undefined,
  api: { listTodos: vi.fn(), createTodo: vi.fn(), uploadAttachment: vi.fn() },
  work: null as object | null,
}));
vi.mock('@/features/cloud/workspace', async (original) => ({
  ...(await original<typeof import('@/features/cloud/workspace')>()),
  useSharedWork: () => fake.work,
  boundProject: (_account: unknown, { id }: { id: string }) => (id === ownerProject.id ? 'proj-1' : null),
}));
vi.mock('@/lib/api/todos', () => fake.api);
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: fake.projectId }),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useQuickAddDrafts } from '@/features/tasks/quick-add-drafts';
import { useTasksModal } from '@/features/tasks/use-tasks-modal';
import { useTodosStore } from '@/features/tasks/use-todos-store';
import { createMockCloudApi, jamesMember, ownerProject, sampleIssue } from '../../cloud-team/__tests__/fixtures';
import { TasksSection } from '../TasksSection';

const todo = (number: number, title: string, status: Todo['status'] = 'open') =>
  ({
    id: `todo-${number}`,
    number,
    title,
    status,
    project_id: 'proj-1',
    labels: [],
    order_index: 0,
  }) as unknown as Todo;

function mount(...todos: Todo[]) {
  fake.api.listTodos.mockResolvedValue(todos);
  return render(
    <DaemonPortProvider port={31415}>
      <TooltipProvider>
        <TasksSection />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}
const input = () => screen.getByPlaceholderText('New task');
const chip = () => screen.queryByTestId('session-panel-tasks-attachments');

beforeEach(() => {
  vi.resetAllMocks();
  fake.projectId = 'proj-1';
  fake.work = null;
  useTodosStore.setState({ entries: {} });
  useQuickAddDrafts.setState({ drafts: {} });
  useTasksModal.setState({ quickOpen: false, edit: null, shared: null });
});

describe('TasksSection', () => {
  it('stays away without an active project, and loads nothing', () => {
    fake.projectId = undefined;
    mount();
    expect(screen.queryByRole('region')).toBeNull();
    expect(fake.api.listTodos).not.toHaveBeenCalled();
  });

  it('lists the tasks that are not done, the newest first, and opens one to edit', async () => {
    mount(
      todo(11, 'Fix the rail'),
      todo(12, 'Ship the stack', 'in_progress'),
      todo(14, 'Polish the empty state'),
      todo(13, 'Old work', 'done'),
    );
    const ship = await screen.findByRole('button', { name: /Ship the stack/ });
    expect(fake.api.listTodos).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1');
    expect(screen.getAllByRole('button').map((row) => row.textContent)).toEqual([
      'Polish the empty state#14',
      'Ship the stack#12',
      'Fix the rail#11',
    ]);
    expect(screen.getByRole('heading')).toHaveTextContent(/^Project tasks$/);
    fireEvent.click(ship);
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: 'todo-12' });
  });

  it('lists what the team still has to do in a shared project before the own tasks', async () => {
    const account = { api: createMockCloudApi(), profile: jamesMember, signal: new AbortController().signal };
    const mine = { ...sampleIssue, assigneeId: ownerProject.membershipId };
    const issues = [
      mine,
      { ...mine, id: 'iss-2', title: 'Old brief', status: 'done' },
      { ...mine, id: 'iss-3', title: 'Elsewhere', projectId: 'proj-other' },
    ];
    const projects = [ownerProject, { ...ownerProject, id: 'proj-other' }];
    fake.work = { account, failed: false, snapshot: { projects, issues } };
    mount(todo(11, 'Fix the rail'));
    await screen.findByText('Fix the rail');
    expect(screen.getAllByRole('button').map((row) => row.textContent)).toEqual([
      'Finalize launch briefYou',
      'Fix the rail#11',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Finalize launch brief/ }));
    expect(useTasksModal.getState().shared).toMatchObject({ task: { issue: mine, projectId: 'proj-1' } });
  });
});

it('says the tasks are loading or could not be loaded, and nothing beside New task once there are none', async () => {
  let fail!: (error: Error) => void;
  fake.api.listTodos.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  mount();
  expect(screen.getByRole('status')).toHaveTextContent('Loading tasks…');
  fail(new Error('offline'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the tasks · offline');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByTestId('session-panel-card-tasks')).toHaveTextContent(/^Project tasks$/));
  expect(input()).toBeInTheDocument();
});

describe('TasksSection — adding a task', () => {
  const paste = (name: string, type = 'image/png') =>
    fireEvent.paste(input(), { clipboardData: { files: [new File(['x'], name, { type })] } });
  const enter = (title: string) => {
    fireEvent.change(input(), { target: { value: title } });
    fireEvent.keyDown(input(), { key: 'Enter' });
  };

  it('creates it on Enter and clears the row for the next one, unless it has no title', async () => {
    mount();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    fake.api.createTodo.mockResolvedValue(todo(15, 'Ship the panel'));
    enter('   ');
    enter('  Ship the panel  ');
    await waitFor(() => expect(input()).toHaveValue(''));
    expect(fake.api.createTodo).toHaveBeenCalledExactlyOnceWith(31415, {
      title: 'Ship the panel',
      requestId: expect.any(String),
      projectId: 'proj-1',
    });
  });

  it.each(['', 'Draft'])('Escape discards the pictures with the title "%s"', async (title) => {
    mount();
    fireEvent.change(input(), { target: { value: title } });
    paste('old.png');
    await waitFor(() => expect(chip()).toHaveTextContent('1 attachment'));
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input()).toHaveValue('');
    expect(chip()).toBeNull();
    fake.api.createTodo.mockResolvedValue(todo(22, 'Next'));
    enter('Next');
    await waitFor(() => expect(input()).toHaveValue(''));
    expect(fake.api.uploadAttachment).not.toHaveBeenCalled();
  });

  it('keeps the title and the images of each project while the panel is away', async () => {
    const view = mount();
    fireEvent.change(input(), { target: { value: 'Check the limits' } });
    paste('shot.png');
    await waitFor(() => expect(chip()).not.toBeNull());
    view.unmount();
    fake.projectId = 'proj-2';
    const other = mount();
    expect(input()).toHaveValue('');
    other.unmount();
    fake.projectId = 'proj-1';
    mount();
    expect(input()).toHaveValue('Check the limits');
    expect(chip()).toHaveTextContent('1 attachment');
  });

  it('says under the row why it failed, keeps the title, and forgets the failure on the next edit', async () => {
    mount();
    fake.api.createTodo.mockRejectedValue(new Error('Not found'));
    enter('Ship the panel');
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t create the task: Not found');
    expect(input()).toHaveValue('Ship the panel');
    fireEvent.change(input(), { target: { value: 'Ship the panels' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps only the image that failed and retries on the same task after a lost reply', async () => {
    mount();
    fake.api.createTodo.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(todo(21, 'Check images'));
    fake.api.uploadAttachment
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue(undefined);
    paste('first.png');
    await waitFor(() => expect(chip()).toHaveTextContent('1 attachment'));
    paste('second.png');
    await waitFor(() => expect(chip()).toHaveTextContent('2 attachments'));
    enter('Check images');
    await screen.findByRole('alert');
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(chip()).toHaveTextContent('1 attachment'));
    const [first, retry] = fake.api.createTodo.mock.calls;
    expect(first?.[1].requestId).toBeTruthy();
    expect(retry?.[1].requestId).toBe(first?.[1].requestId);
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(chip()).toBeNull());
    expect(fake.api.createTodo).toHaveBeenCalledTimes(2);
    expect(fake.api.uploadAttachment.mock.calls.map(([, id, file]) => [id, file.filename])).toEqual([
      ['todo-21', 'first.png'],
      ['todo-21', 'second.png'],
      ['todo-21', 'second.png'],
    ]);
  });

  it('keeps the warning for a rejected image until the next paste', async () => {
    mount();
    const large = new File(['x'], 'large.png', { type: 'image/png' });
    Object.defineProperty(large, 'size', { value: 11 * 1024 * 1024 });
    const files = [large, new File(['x'], 'small.png', { type: 'image/png' })];
    fireEvent.paste(input(), { clipboardData: { files } });
    await waitFor(() => expect(chip()).toHaveTextContent('1 attachment'));
    expect(screen.getByRole('alert')).toHaveTextContent('10 MB');
    paste('another.png');
    await waitFor(() => expect(chip()).toHaveTextContent('2 attachments'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('uploads the images pasted into it, which can be discarded before', async () => {
    mount();
    paste('notes.pdf', 'application/pdf');
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Attachment not added\. Only image files/);
    expect(chip()).toBeNull();
    paste('gone.png');
    await waitFor(() => expect(chip()).toHaveTextContent(/^1 attachment$/));
    paste('gone-2.png');
    await waitFor(() => expect(chip()).toHaveTextContent('2 attachments'));
    fireEvent.click(screen.getByRole('button', { name: 'Discard attachments' }));
    expect(chip()).toBeNull();

    paste('shot.png');
    await waitFor(() => expect(chip()).not.toBeNull());
    fake.api.createTodo.mockResolvedValue(todo(99, 'With screenshot'));
    enter('With screenshot');
    await waitFor(() => expect(chip()).toBeNull());
    expect(fake.api.uploadAttachment).toHaveBeenCalledExactlyOnceWith(
      31415,
      'todo-99',
      expect.objectContaining({ filename: 'shot.png', mimeType: 'image/png' }),
    );
  });
});
