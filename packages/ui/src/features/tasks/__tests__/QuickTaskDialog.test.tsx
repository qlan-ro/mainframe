import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import * as todosApi from '@/lib/api/todos';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { QuickTaskDialog } from '../QuickTaskDialog';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  uploadAttachment: vi.fn(),
  createTodo: vi.fn(async (_port: number, input: object) => ({ id: 'new-task', ...input })),
  updateTodo: vi.fn(async (_port: number, id: string, input: object) => ({ id, ...input })),
}));

/** The form focuses its title a frame after it opens. */
const titleFocused = () => waitFor(() => expect(screen.getByTestId('tasks-quick-title')).toHaveFocus());

/** The part of IndexedDB a draft needs, telling every write. */
function memoryDatabase(onPut: (draft: { fields: { title: string } }) => void) {
  const rows = new Map<string, unknown>();
  const later = (run: () => void) => void queueMicrotask(run);
  const transaction = () => {
    const tx = {
      oncomplete: () => {},
      objectStore: () => ({
        get: (key: string) => ({ result: rows.get(key) }),
        put: (value: { fields: { title: string } }, key: string) => {
          rows.set(key, value);
          onPut(value);
          return {};
        },
      }),
    };
    later(() => tx.oncomplete());
    return tx;
  };
  return {
    open: () => {
      const request = { result: { transaction }, onsuccess: () => {} };
      later(() => request.onsuccess());
      return request;
    },
  };
}

const sizes = { 'tasks-quick': { width: 580, height: 510 } };
const longDescription = Array.from({ length: 100 }, (_, index) => `Description line ${index + 1}`).join('\n');

function QuickTaskHarness({ unresolved = false }: { unresolved?: boolean }) {
  const [projectId, setProjectId] = useState<string | null>(unresolved ? null : 'proj-1');
  const [open, setOpen] = useState(true);
  return (
    <>
      <QuickTaskDialog
        port={31415}
        projectId={projectId}
        projects={[{ id: 'proj-1', name: 'Mainframe', path: '/project', createdAt: '', lastOpenedAt: '' }]}
        onSelectProject={setProjectId}
        open={open}
        onClose={() => setOpen(false)}
      />
      <button onClick={() => setOpen(true)}>Reopen</button>
      <ConfirmDialogHost />
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useUiPrefs.setState({ dialogSizes: sizes });
});

const type = (title: string) => fireEvent.change(screen.getByTestId('tasks-quick-title'), { target: { value: title } });

describe('QuickTaskDialog', () => {
  it('saves what was edited after the reply to the first try was lost', async () => {
    render(<QuickTaskHarness />);
    const daemon = new Map<string, object>();
    vi.mocked(todosApi.createTodo).mockImplementationOnce(async (_port, input) => {
      daemon.set(input.requestId!, { id: 'first', ...input });
      throw new Error('offline');
    });
    type('Fix login');
    fireEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.getByTestId('tasks-quick-title')).toBeEnabled());

    vi.mocked(todosApi.createTodo).mockImplementationOnce(
      async (_port, input) => daemon.get(input.requestId!) as todosApi.Todo,
    );
    vi.mocked(todosApi.updateTodo).mockRejectedValueOnce(new Error('offline'));
    type('Fix login on Safari');
    fireEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(todosApi.updateTodo).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByTestId('tasks-quick-title')).toBeEnabled());
    expect(screen.getByTestId('tasks-quick-title')).toHaveValue('Fix login on Safari');

    vi.mocked(todosApi.createTodo).mockImplementationOnce(
      async (_port, input) => daemon.get(input.requestId!) as todosApi.Todo,
    );
    fireEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(todosApi.updateTodo).toHaveBeenLastCalledWith(
      31415,
      'first',
      expect.objectContaining({ title: 'Fix login on Safari' }),
    );
  });

  it('enables resizing after project selection and closes without leaving the page locked', async () => {
    const user = userEvent.setup();
    render(<QuickTaskHarness unresolved />);
    const dialog = screen.getByRole('dialog');
    expect(screen.queryByTestId('dialog-resize-grabber-tasks-quick')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('tasks-quick-project-proj-1'));

    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(screen.getByTestId('dialog-resize-grabber-tasks-quick')).toBeInTheDocument();
    expect(dialog).toHaveStyle({ width: '580px', height: '510px' });
    expect(screen.getByTestId('tasks-quick-title')).toBeInTheDocument();
    await user.click(screen.getByTestId('dialog-close'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.pointerEvents).not.toBe('none');
    expect(useUiPrefs.getState().dialogSizes).toEqual(sizes);
  });

  it('requires a title and creates with the defaults and the full body', async () => {
    render(<QuickTaskHarness />);
    expect(screen.getByTestId('tasks-quick-create')).toHaveAttribute('aria-disabled', 'true');

    fireEvent.change(screen.getByTestId('tasks-quick-title'), { target: { value: 'Long task' } });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    const user = userEvent.setup();
    const body = screen.getByTestId('tasks-quick-body');
    await user.click(body);
    await user.paste(longDescription);
    await user.keyboard('{Control>}{End}{/Control} revised');
    expect(body).toHaveValue(`${longDescription} revised`);
    await user.click(screen.getByTestId('tasks-quick-create'));

    await waitFor(() =>
      expect(todosApi.createTodo).toHaveBeenCalledExactlyOnceWith(31415, {
        projectId: 'proj-1',
        requestId: expect.any(String),
        title: 'Long task',
        body: `${longDescription} revised`,
        type: 'feature',
        priority: 'medium',
      }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['tasks-quick-title', 'tasks-quick-body'])('creates on Meta+Enter from %s', async (testId) => {
    render(<QuickTaskHarness />);
    await userEvent.type(screen.getByTestId('tasks-quick-title'), 'Keyboard shortcut task');
    await userEvent.click(screen.getByTestId(testId));
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    await waitFor(() => expect(todosApi.createTodo).toHaveBeenCalledOnce());
  });

  it('retains a draft and pasted image on close, retries only the upload and clears on success', async () => {
    const user = userEvent.setup();
    const shell = render(<QuickTaskHarness />);
    await titleFocused();
    await user.type(screen.getByTestId('tasks-quick-title'), 'Draft');
    await user.type(screen.getByTestId('tasks-quick-body'), 'Details');
    fireEvent.paste(screen.getByTestId('tasks-quick-body'), {
      clipboardData: { files: [new File(['image'], 'image.png', { type: 'image/png' })] },
    });
    await screen.findByAltText('image.png');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    shell.unmount();
    render(<QuickTaskHarness />);
    expect(screen.getByTestId('tasks-quick-body')).toHaveValue('Details');
    expect(screen.getByAltText('image.png')).toBeVisible();
    vi.mocked(todosApi.uploadAttachment).mockRejectedValueOnce(new Error('offline'));
    await titleFocused();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByText('Retry'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(todosApi.createTodo).toHaveBeenCalledOnce();
    expect(todosApi.uploadAttachment).toHaveBeenCalledTimes(2);
    await user.click(screen.getByText('Reopen'));
    expect(screen.getByTestId('tasks-quick-title')).toHaveValue('');
  });
  it('keeps only the unfinished lines after a partial create', async () => {
    render(<QuickTaskHarness />);
    vi.mocked(todosApi.createTodo)
      .mockResolvedValueOnce({ id: 'one', title: 'One', type: 'feature', priority: 'medium' } as todosApi.Todo)
      .mockRejectedValueOnce(new Error('offline'));
    await titleFocused();
    await userEvent.paste('1. One\n- Two\n• Three');
    await waitFor(() => expect(screen.getByTestId('tasks-quick-line-2')).toHaveFocus());
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    const left = () =>
      screen.getAllByRole('textbox', { name: /^Task \d/ }).map((row) => (row as HTMLInputElement).value);
    await waitFor(() => expect(left()).toEqual(['Two', 'Three']));
    expect(todosApi.createTodo).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(todosApi.createTodo).mock.calls;
    await userEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.map(([, input]) => input.title)).toEqual(['One', 'Two', 'Two', 'Three']);
    expect(calls[2]![1].requestId).toBe(calls[1]![1].requestId);
    expect(new Set(calls.map(([, input]) => input.requestId)).size).toBe(3);
  });
});

it('drops, splits and joins the lines of a pasted list', async () => {
  const user = userEvent.setup();
  render(<QuickTaskHarness />);
  await titleFocused();
  await user.paste('1. One\n\n- Two\n• Three');
  const rows = () =>
    screen.queryAllByRole('textbox', { name: /^Task \d/ }).map((row) => (row as HTMLInputElement).value);
  await waitFor(() => expect(screen.getByTestId('tasks-quick-line-2')).toHaveFocus());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.getByTestId('tasks-quick-line-3')).toHaveFocus());
  await user.keyboard('Four');
  await user.click(screen.getByRole('button', { name: 'Leave out Two' }));
  expect(rows()).toEqual(['One', 'Three', 'Four']);
  await user.click(screen.getByRole('button', { name: 'Make it one task' }));
  expect(screen.getByTestId('tasks-quick-title')).toHaveValue('One');
  expect(screen.getByTestId('tasks-quick-body')).toHaveValue('Three\nFour');
});

describe('the saved draft', () => {
  const worker = (id: string) =>
    setActiveDaemon({ id, kind: 'remote', label: id, baseUrl: 'http://worker', token: 't' });
  afterEach(() => {
    vi.unstubAllGlobals();
    setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null });
  });

  it('opens and creates tasks when the browser database fails', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('blocked');
      },
    });
    worker('no-database');
    render(<QuickTaskHarness />);
    await screen.findByRole('dialog');
    type('Still works');
    fireEvent.keyDown(screen.getByTestId('tasks-quick-title'), { key: 'Escape' });
    fireEvent.click(screen.getByText('Reopen'));
    expect(screen.getByTestId('tasks-quick-title')).toHaveValue('Still works');
    fireEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(todosApi.createTodo).toHaveBeenCalledOnce();
  });

  it('is written once for a run of typing, and before the task is created', async () => {
    const written: string[] = [];
    vi.stubGlobal(
      'indexedDB',
      memoryDatabase((draft) => written.push(draft.fields.title)),
    );
    worker('database');
    render(<QuickTaskHarness />);
    await screen.findByRole('dialog');
    for (const title of ['F', 'Fi', 'Fix']) type(title);
    expect(written).toEqual([]);
    await waitFor(() => expect(written).toEqual(['Fix']));

    type('Fix it');
    let atCreate: string[] = [];
    vi.mocked(todosApi.createTodo).mockImplementationOnce(async (_port, input) => {
      atCreate = [...written];
      return { id: 'new-task', ...input } as todosApi.Todo;
    });
    fireEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(atCreate).toEqual(['Fix', 'Fix it']);
  });

  it('is written at once when a quit hides the window, but only if something is unsaved', async () => {
    const written: string[] = [];
    vi.stubGlobal(
      'indexedDB',
      memoryDatabase((draft) => written.push(draft.fields.title)),
    );
    worker('quit');
    render(<QuickTaskHarness />);
    await screen.findByRole('dialog');
    type('Last words');
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(written).toEqual(['Last words']);
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockRestore();
    expect(written).toEqual(['Last words']);
  });
});
