import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TaskCard } from '../../TaskCard';
import { PublishTaskDialog } from '../PublishTaskDialog';
import { useGitHubSyncStore } from '../use-github-sync-store';
import type { Todo } from '@/lib/api/todos';
it('offers publication to the linked repository from the task context menu', async () => {
  const todo: Todo = {
    id: 'login',
    project_id: 'app',
    number: 5,
    title: 'Restore sign in',
    body: '',
    priority: 'medium',
    type: 'feature',
    labels: [],
    assignees: [],
    dependencies: [],
    order_index: 0,
    created_at: '',
    updated_at: '',
    status: 'open',
  };
  useGitHubSyncStore.setState({
    projectId: 'app',
    link: {
      projectId: 'app',
      owner: 'example',
      repo: 'app',
      remoteName: 'origin',
      credentialLabel: 'github',
      lastSyncedAt: null,
    },
  });
  render(
    <TooltipProvider>
      <TaskCard todo={todo} onEdit={vi.fn()} onDelete={vi.fn()} onStartSession={vi.fn()} />
      <PublishTaskDialog />
    </TooltipProvider>,
  );
  fireEvent.contextMenu(screen.getByTestId('tasks-card-5'));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Publish to GitHub' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('example/app');
});
