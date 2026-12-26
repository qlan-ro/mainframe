import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import * as todosApi from '@/lib/api/todos';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { QuickTaskDialog } from '../QuickTaskDialog';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  uploadAttachment: vi.fn(),
  createTodo: vi.fn().mockResolvedValue({ id: 'new-task' }),
}));

/** The form focuses its title a frame after it opens. */
const titleFocused = () => waitFor(() => expect(screen.getByTestId('tasks-quick-title')).toHaveFocus());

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

describe('QuickTaskDialog', () => {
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

  it('gates Create on a title, offers no Critical pill, and creates with the defaults and the full body', async () => {
    render(<QuickTaskHarness />);
    expect(screen.queryByTestId('tasks-quick-bug')).toBeNull();
    expect(screen.queryByTestId('tasks-quick-priority-critical')).toBeNull();
    expect(screen.getByTestId('tasks-quick-create')).toBeDisabled();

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
      .mockResolvedValueOnce({ id: 'one' } as todosApi.Todo)
      .mockRejectedValueOnce(new Error('offline'));
    await titleFocused();
    await userEvent.paste('1. One\n- Two\n• Three');
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    await waitFor(() => expect(screen.getByTestId('tasks-quick-title')).toHaveValue('Two\nThree'));
    expect(todosApi.createTodo).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(todosApi.createTodo).mock.calls;
    await userEvent.click(screen.getByTestId('tasks-quick-create'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.map(([, input]) => input.title)).toEqual(['One', 'Two', 'Two', 'Three']);
    expect(calls[2]![1].requestId).toBe(calls[1]![1].requestId);
    expect(new Set(calls.map(([, input]) => input.requestId)).size).toBe(3);
  });
});
