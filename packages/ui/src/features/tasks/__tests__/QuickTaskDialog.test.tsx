import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import * as todosApi from '@/lib/api/todos';
import { QuickTaskDialog } from '../QuickTaskDialog';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  createTodo: vi.fn().mockResolvedValue({ id: 'new-task' }),
}));

const sizes = { 'tasks-quick': { width: 580, height: 510 } };
const longDescription = Array.from({ length: 100 }, (_, index) => `Description line ${index + 1}`).join('\n');

function QuickTaskHarness({ unresolved = false }: { unresolved?: boolean }) {
  const [projectId, setProjectId] = useState<string | null>(unresolved ? null : 'proj-1');
  const [open, setOpen] = useState(true);
  return (
    <QuickTaskDialog
      port={31415}
      projectId={projectId}
      projects={[{ id: 'proj-1', name: 'Mainframe', path: '/project', createdAt: '', lastOpenedAt: '' }]}
      filterProjectId={null}
      onSelectProject={setProjectId}
      open={open}
      onClose={() => setOpen(false)}
    />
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
    for (const p of ['low', 'medium', 'high']) expect(screen.getByTestId(`tasks-quick-priority-${p}`)).toBeTruthy();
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
});
