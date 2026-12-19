import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MyWork, readGlobalMemory } from '../MyWork';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'project-fixture', name: 'Local project' }] }),
}));

const assignment = {
  id: 'issue-42',
  projectId: 'shared-fixture',
  projectName: 'Shared project',
  title: 'Review the draft',
  status: 'Open',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

function work(accountId: string | null, assignments = [assignment], openAssignment = vi.fn()) {
  return (
    <MyWork accountId={accountId} assignments={assignments} openAssignment={openAssignment}>
      <p>Assistant fixture</p>
    </MyWork>
  );
}

describe('My Work', () => {
  it('keeps offline personal edits with the account across remounts', async () => {
    const user = userEvent.setup();
    const view = render(work(null, []));
    expect(screen.getByText('No assignments across your projects.')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Personal assistant' })).getByText('Assistant fixture'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();

    await user.type(screen.getByRole('textbox', { name: 'New item for today' }), 'Check the plan');
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('option', { name: 'Local project' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(screen.getByRole('list', { name: 'Today' })).getByText('Local project')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Edit Check the plan' }));
    const title = screen.getByRole('textbox', { name: 'Item title' });
    await user.clear(title);
    await user.type(title, 'Send the plan');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('checkbox', { name: 'Complete Send the plan' }));

    view.rerender(work('account-fixture', []));
    expect(screen.getByText('Nothing planned for today.')).toBeVisible();
    view.rerender(work(null, []));
    expect(screen.getByRole('checkbox', { name: 'Complete Send the plan' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Remove Send the plan from Today' }));
    expect(screen.getByText('Nothing planned for today.')).toBeVisible();
  });

  it('keeps one live assignment reference and hides the task when access is revoked', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const view = render(work('assigned-fixture', [assignment], open));
    await user.click(screen.getByRole('button', { name: 'Add to Today' }));
    expect(screen.queryByRole('button', { name: 'Add to Today' })).toBeNull();

    const today = within(screen.getByRole('list', { name: 'Today' }));
    expect(today.getAllByRole('listitem')).toHaveLength(1);
    await user.click(today.getByRole('button', { name: assignment.title }));
    expect(open).toHaveBeenCalledWith(assignment.id);
    const stored = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.getItem(localStorage.key(index) ?? ''),
    ).join('');
    expect(stored).toContain(assignment.id);
    expect(stored).not.toContain(assignment.title);
    expect(stored).not.toContain(assignment.projectName);

    view.rerender(work('assigned-fixture', [{ ...assignment, title: 'Updated task' }], open));
    expect(today.getByRole('button', { name: 'Updated task' })).toBeVisible();
    view.rerender(work('assigned-fixture', [], open));
    expect(today.getByText('Assignment unavailable')).toBeVisible();
    expect(today.queryByRole('button', { name: 'Updated task' })).toBeNull();
  });

  it('keeps global preferences per account and supports cancel and clearing', async () => {
    const user = userEvent.setup();
    const view = render(work('memory-fixture'));
    const openMemory = () => user.click(screen.getByRole('button', { name: 'Memory' }));
    const field = () => screen.getByRole('textbox', { name: 'Global preferences' });
    await openMemory();
    await user.type(field(), 'Use short replies');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(readGlobalMemory('memory-fixture')).toBe('Use short replies');
    expect(readGlobalMemory(null)).toBe('');
    view.rerender(work(null));
    await openMemory();
    expect(field()).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    view.rerender(work('memory-fixture'));
    await openMemory();
    await user.clear(field());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(readGlobalMemory('memory-fixture')).toBe('Use short replies');
    await openMemory();
    await user.clear(field());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(readGlobalMemory('memory-fixture')).toBe('');
  });

  it('retains failed Today and memory writes for retry', async () => {
    const user = userEvent.setup();
    const view = render(work('retry-fixture'));
    const failure = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    });
    await user.type(screen.getByRole('textbox', { name: 'New item for today' }), 'Keep this item');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t save Today');
    expect(screen.getByText('Keep this item')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Memory' }));
    await user.type(screen.getByRole('textbox', { name: 'Global preferences' }), 'Keep this preference');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Couldn’t save memory');

    view.rerender(work(null));
    view.rerender(work('retry-fixture'));
    failure.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await user.click(screen.getByRole('button', { name: 'Memory' }));
    expect(screen.getByRole('textbox', { name: 'Global preferences' })).toHaveValue('Keep this preference');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(readGlobalMemory('retry-fixture')).toBe('Keep this preference');
    view.rerender(work(null));
    view.rerender(work('retry-fixture'));
    expect(screen.getByText('Keep this item')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
