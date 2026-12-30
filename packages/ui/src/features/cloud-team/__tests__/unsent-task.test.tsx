/** What a person writes in a shared task, when they close it by accident and when Cloud can't be reached. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Toaster } from '@/components/ui/sonner';
import { useCloudAccount, type Account } from '../../cloud/account';
import { SharedIssues } from '../../cloud/SharedWork';
import { bindLocalProject, CloudSync, projectAccess, refreshCloud } from '../../cloud/workspace';
import { SharedTaskDialog } from '../../tasks/shared/SharedTaskDialog';
import { useTasksModal } from '../../tasks/use-tasks-modal';
import { createMockCloudApi, jamesMember, ownerProject, sampleIssue, workspaceAnswer } from './fixtures';

const outage = new TypeError('Couldn’t reach Mainframe Cloud. Check your connection and try again.');
const shared = workspaceAnswer({ projects: [ownerProject], issues: [sampleIssue] });

afterEach(() => {
  toast.dismiss();
  cleanup();
  act(() => {
    useCloudAccount.setState({ account: null });
    useTasksModal.setState({ shared: null });
  });
  localStorage.clear();
});

async function show() {
  const api = createMockCloudApi({ workspace: vi.fn().mockResolvedValue(shared) });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  bindLocalProject(account, ownerProject, 'p');
  useCloudAccount.setState({ account });
  render(
    <>
      <CloudSync />
      <SharedIssues localId="p">
        {(list) =>
          list ? (
            <>
              <button onClick={() => list.open(sampleIssue.id)}>Task</button>
              <button onClick={list.create}>New</button>
            </>
          ) : (
            <p>No list</p>
          )
        }
      </SharedIssues>
      <SharedTaskDialog />
      <Toaster />
    </>,
  );
  await screen.findByRole('button', { name: 'Task' });
  return { api, account, user: userEvent.setup() };
}

async function fails(api: Account['api'], error: Error) {
  vi.mocked(api.workspace).mockRejectedValueOnce(error);
  await act(refreshCloud);
}

const detail = () => screen.queryByTestId('cloud-issues-detail-dialog');
const comment = () => screen.getByTestId('cloud-issues-comment-input');

it.each([
  ['a comment', 'cloud-issues-comment-input', 'Your comment wasn’t posted'],
  ['the description', 'cloud-issues-edit-description', `“${sampleIssue.title}” wasn’t saved`],
])('closes on Escape and Reopen brings back %s, and a click outside does nothing', async (_name, field, reason) => {
  const { user } = await show();
  await user.click(screen.getByRole('button', { name: 'Task' }));
  if (field === 'cloud-issues-edit-description')
    await user.click(await screen.findByTestId('cloud-issues-read-description'));
  await user.type(await screen.findByTestId(field), ' More');
  await user.click(document.querySelector('[data-slot=dialog-overlay]')!);
  expect(detail()).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(detail()).toBeNull();
  expect(await screen.findByText(reason)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reopen' }));
  if (!screen.queryByTestId(field)) await user.click(await screen.findByTestId('cloud-issues-read-description'));
  expect((screen.getByTestId(field) as HTMLTextAreaElement).value).toMatch(/ More$/);
});

it('closes an unchanged task at once, and one being saved only after the answer', async () => {
  const { user, api } = await show();
  await user.click(screen.getByRole('button', { name: 'Task' }));
  await screen.findByTestId('cloud-issues-read-title');
  await user.keyboard('{Escape}');
  expect(detail()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();

  let refuse!: (error: Error) => void;
  vi.mocked(api.updateIssue).mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
  await user.click(screen.getByRole('button', { name: 'Task' }));
  await user.click(await screen.findByTestId('cloud-issues-read-title'));
  await user.type(await screen.findByTestId('cloud-issues-edit-title'), '!');
  await user.click(screen.getByTestId('cloud-issues-edit-save'));
  await user.keyboard('{Escape}');
  expect(detail()).toBeInTheDocument();
  await act(async () => refuse(outage));
  expect(screen.getByTestId('cloud-issues-edit-error')).toHaveTextContent('Couldn’t reach Mainframe Cloud.');
});

it('brings a new task back with everything typed, and starts an empty one from the button', async () => {
  const { user } = await show();
  await user.click(screen.getByRole('button', { name: 'New' }));
  await user.type(screen.getByTestId('cloud-issues-create-description'), 'Call them');
  await user.keyboard('{Escape}');
  expect(await screen.findByText('New task wasn’t saved')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reopen' }));
  expect(screen.getByTestId('cloud-issues-create-description')).toHaveValue('Call them');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'New' }));
  expect(screen.getByTestId('cloud-issues-create-description')).toHaveValue('');
});

it.each([
  ['on the project page', (_user: ReturnType<typeof userEvent.setup>) => _user.click(screen.getByText('Task'))],
  [
    'on the Tasks page',
    async () =>
      act(() => {
        const task = { issue: sampleIssue, project: ownerProject, projectId: 'p', assignee: '' };
        useTasksModal.getState().openShared({ task });
      }),
  ],
])('keeps an open task and its comment %s through an outage, until access ends', async (_name, openTask) => {
  const { user, api } = await show();
  await openTask(user);
  await user.type(await screen.findByTestId('cloud-issues-comment-input'), 'Ship on Monday');
  await fails(api, outage);
  await fails(api, new CloudError(503, 'internal', 'Down'));
  expect(comment()).toHaveValue('Ship on Monday');
  expect(screen.getByTestId('cloud-away')).toHaveTextContent('Couldn’t reach Mainframe Cloud.');
  expect(screen.getByText('No list')).toBeInTheDocument();
  expect(projectAccess('p')).toBeUndefined();
  vi.mocked(api.comment).mockRejectedValueOnce(outage);
  await user.click(screen.getByTestId('cloud-issues-comment-submit'));
  expect(screen.getByTestId('cloud-issues-comment-error')).toHaveTextContent('Couldn’t reach Mainframe Cloud.');

  await act(refreshCloud);
  expect(screen.queryByTestId('cloud-away')).toBeNull();
  expect(comment()).toHaveValue('Ship on Monday');
  await user.click(screen.getByTestId('cloud-issues-comment-submit'));
  await waitFor(() => expect(comment()).toHaveValue(''));
  expect(comment()).toHaveFocus();
});

it.each([
  [
    'the person was removed',
    (api: Account['api']) => vi.mocked(api.workspace).mockResolvedValueOnce(workspaceAnswer()),
  ],
  [
    'Cloud refuses',
    (api: Account['api']) => vi.mocked(api.workspace).mockRejectedValueOnce(new CloudError(403, 'forbidden', 'No.')),
  ],
  ['the person signed out', () => act(() => useCloudAccount.setState({ account: null }))],
])('hides an open task as soon as %s, also after an outage', async (_name, end) => {
  const { user, api } = await show();
  await user.click(screen.getByRole('button', { name: 'Task' }));
  await user.type(await screen.findByTestId('cloud-issues-comment-input'), 'Ship on Monday');
  await fails(api, outage);
  expect(comment()).toBeInTheDocument();
  end(api);
  await act(refreshCloud);
  expect(detail()).toBeNull();
  await fails(api, outage);
  expect(detail()).toBeNull();
});
