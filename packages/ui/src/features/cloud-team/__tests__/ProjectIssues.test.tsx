import { useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CloudError, type CloudIssue } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ProjectIssues } from '../index';
import { IssueCreateDialog, IssueDetailDialog } from '../issue-dialogs';
import type { ProjectIssuesProps } from '../ProjectIssues';
import { createMockCloudApi, jamesMember, oliviaMember, ownerProject, sampleComment, sampleIssue } from './fixtures';

beforeAll(async () => void (await Promise.all([IssueCreateDialog.load(), IssueDetailDialog.load()])));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const list: ProjectIssuesProps['children'] = ({ members, open, create }) => (
  <>
    <output aria-label="Members">{members.map((m) => m.name).join()}</output>
    <button onClick={create}>New task</button>
    <button onClick={() => open(sampleIssue.id)}>{sampleIssue.title}</button>
  </>
);

describe('ProjectIssues', () => {
  it('creates an issue with assignee and reuses requestId on retry after failure', async () => {
    const user = userEvent.setup();
    const createIssue = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(503, 'offline', 'Offline'))
      .mockResolvedValueOnce(sampleIssue);
    const members = vi.fn().mockResolvedValue([jamesMember]);
    const api = createMockCloudApi({ createIssue, members });
    const onChanged = vi.fn();

    render(
      <ProjectIssues api={api} project={ownerProject} issues={[]} onChanged={onChanged}>
        {list}
      </ProjectIssues>,
    );
    await waitFor(() => expect(screen.getByLabelText('Members')).toHaveTextContent(jamesMember.name));

    members.mockResolvedValue([jamesMember, oliviaMember]);
    await user.click(screen.getByRole('button', { name: 'New task' }));
    await user.type(screen.getByTestId('cloud-issues-create-title'), 'Ship launch checklist');
    await user.type(screen.getByTestId('cloud-issues-create-description'), 'Verify every link');
    await user.click(screen.getByTestId('cloud-issues-create-assignee'));
    await user.click(await screen.findByRole('option', { name: oliviaMember.name }));
    await user.click(screen.getByTestId('cloud-issues-create-submit'));

    expect(await screen.findByTestId('cloud-issues-create-error')).toHaveTextContent('Offline');
    await user.click(screen.getByTestId('cloud-issues-create-submit'));

    await waitFor(() => expect(screen.queryByTestId('cloud-issues-create-dialog')).toBeNull());
    expect(createIssue).toHaveBeenCalledTimes(2);
    const firstCall = createIssue.mock.calls[0]?.[1];
    const secondCall = createIssue.mock.calls[1]?.[1];
    expect(firstCall.requestId).toBe(secondCall.requestId);
    expect(secondCall).toMatchObject({
      title: 'Ship launch checklist',
      description: 'Verify every link',
      assigneeId: oliviaMember.membershipId,
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('opens an issue, updates status/unassign, and posts a comment while preserving draft on failure', async () => {
    const user = userEvent.setup();
    const comment = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(503, 'offline', 'Offline'))
      .mockResolvedValueOnce({
        ...sampleComment,
        id: 'com-2',
        authorId: ownerProject.membershipId,
        body: 'Ready for review',
      });
    const api = createMockCloudApi({ comment });
    const onChanged = vi.fn();

    render(
      <ProjectIssues api={api} project={ownerProject} issues={[sampleIssue]} onChanged={onChanged}>
        {list}
      </ProjectIssues>,
    );
    await user.click(screen.getByRole('button', { name: sampleIssue.title }));

    expect(await screen.findByTestId(`cloud-issues-comment-${sampleComment.id}`)).toHaveTextContent(
      /^Olivia.*Looks good to me\.$/,
    );

    await user.click(screen.getByTestId('cloud-issues-edit-status'));
    await user.click(await screen.findByRole('option', { name: 'In progress' }));
    await user.click(screen.getByTestId('cloud-issues-edit-assignee'));
    expect(await screen.findByRole('option', { name: 'James (you)' })).toBeVisible();
    await user.click(await screen.findByRole('option', { name: 'Unassigned' }));
    expect(api.updateIssue).toHaveBeenNthCalledWith(1, ownerProject.id, sampleIssue.id, {
      status: 'in_progress',
      revision: sampleIssue.revision,
    });
    expect(api.updateIssue).toHaveBeenNthCalledWith(2, ownerProject.id, sampleIssue.id, {
      assigneeId: null,
      revision: 3,
    });

    const input = screen.getByTestId('cloud-issues-comment-input');
    await user.type(input, 'Ready for review');
    await user.click(screen.getByTestId('cloud-issues-comment-submit'));
    expect(await screen.findByTestId('cloud-issues-comment-error')).toHaveTextContent('Offline');
    expect(input).toHaveValue('Ready for review');

    await user.click(screen.getByTestId('cloud-issues-comment-submit'));
    expect(await screen.findByTestId('cloud-issues-comment-com-2')).toHaveTextContent(/^You.*Ready for review$/);
    expect(input).toHaveValue('');
    expect(comment.mock.calls[0]?.[3]).toBe(comment.mock.calls[1]?.[3]);
  });

  it('puts the old status back when a pick could not be saved', async () => {
    const user = userEvent.setup();
    const updateIssue = vi.fn().mockRejectedValue(new CloudError(503, 'offline', 'Offline'));
    render(
      <ProjectIssues
        api={createMockCloudApi({ updateIssue })}
        project={ownerProject}
        issues={[sampleIssue]}
        onChanged={vi.fn()}
        openIssueId={sampleIssue.id}
      />,
    );
    await user.click(await screen.findByTestId('cloud-issues-edit-status'));
    await user.click(await screen.findByRole('option', { name: 'Done' }));
    expect(await screen.findByText('Couldn’t set it to Done. Try again.')).toBeVisible();
    expect(screen.getByTestId('cloud-issues-edit-status')).toHaveTextContent('Open');
    expect(screen.getByTestId('cloud-issues-edit-status')).toBeEnabled();
    expect(screen.queryByTestId('cloud-issues-edit-save')).toBeNull();
  });

  it('shows revision conflict UI on 409 stale_revision and supports overwrite with latest revision', async () => {
    const user = userEvent.setup();
    const latestFromServer: CloudIssue = {
      ...sampleIssue,
      title: 'Server updated title',
      status: 'in_progress',
      revision: 5,
    };
    const updateIssue = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(409, 'stale_revision', 'This issue changed. Reload it and try again.'))
      .mockResolvedValueOnce({ ...latestFromServer, title: 'My edited title', revision: 6 });
    const api = createMockCloudApi({
      updateIssue,
      issue: vi.fn().mockResolvedValue(latestFromServer),
    });

    render(
      <ProjectIssues
        api={api}
        project={ownerProject}
        issues={[sampleIssue]}
        onChanged={vi.fn()}
        openIssueId={sampleIssue.id}
      />,
    );

    const heading = await screen.findByTestId('cloud-issues-read-title');
    expect(screen.getByRole('heading', { name: sampleIssue.title })).toContainElement(heading);
    await user.click(heading);
    const titleInput = await screen.findByTestId('cloud-issues-edit-title');
    await user.clear(titleInput);
    await user.type(titleInput, 'My edited title');
    await user.click(screen.getByTestId('cloud-issues-edit-save'));

    const banner = await screen.findByTestId('cloud-issues-conflict');
    expect(banner).toHaveTextContent('Server updated title');
    expect(banner).toHaveTextContent('A teammate changed the title too');
    expect(banner).toHaveTextContent('Theirs');
    expect(screen.getByRole('button', { name: 'Use theirs' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(screen.queryByTestId('cloud-issues-conflict')).toBeNull());
    expect(updateIssue).toHaveBeenLastCalledWith(ownerProject.id, sampleIssue.id, {
      title: 'My edited title',
      revision: 5,
    });
  });

  it('uses their title while keeping my description and their new status', async () => {
    const user = userEvent.setup();
    const latest = { ...sampleIssue, title: 'Revised launch', status: 'done', revision: 4 };
    const updateIssue = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(409, 'stale_revision', 'Changed'))
      .mockResolvedValueOnce({ ...latest, description: 'Verify dates', revision: 5 });
    const api = createMockCloudApi({ updateIssue, issue: vi.fn().mockResolvedValue(latest) });
    render(
      <ProjectIssues
        api={api}
        project={ownerProject}
        issues={[sampleIssue]}
        onChanged={vi.fn()}
        openIssueId={sampleIssue.id}
      />,
    );
    await user.click(await screen.findByTestId('cloud-issues-read-title'));
    await user.type(await screen.findByTestId('cloud-issues-edit-title'), ' today');
    await user.click(screen.getByTestId('cloud-issues-read-description'));
    const input = await screen.findByTestId('cloud-issues-edit-description');
    await user.clear(input);
    await user.type(input, 'Verify dates');
    await user.click(screen.getByTestId('cloud-issues-edit-save'));
    await user.click(await screen.findByRole('button', { name: 'Use theirs' }));
    expect(await screen.findByTestId('cloud-issues-read-title')).toHaveTextContent('Revised launch');
    expect(screen.getByTestId('cloud-issues-read-description')).toHaveTextContent('Verify dates');
    expect(screen.getByTestId('cloud-issues-edit-status')).toHaveTextContent('Done');
    expect(updateIssue).toHaveBeenLastCalledWith(ownerProject.id, sampleIssue.id, {
      description: 'Verify dates',
      revision: 4,
    });
  });

  it('keeps a teammate’s status when saving a description from an older revision', async () => {
    const user = userEvent.setup();
    const latest = { ...sampleIssue, status: 'in_progress', revision: 5 };
    const updateIssue = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(409, 'stale_revision', 'Changed'))
      .mockResolvedValueOnce({ ...latest, description: 'New details', revision: 6 });
    const api = createMockCloudApi({ updateIssue, issue: vi.fn().mockResolvedValue(latest) });
    render(
      <ProjectIssues
        api={api}
        project={ownerProject}
        issues={[sampleIssue]}
        onChanged={vi.fn()}
        openIssueId={sampleIssue.id}
      />,
    );
    await user.click(await screen.findByTestId('cloud-issues-read-description'));
    const description = await screen.findByTestId('cloud-issues-edit-description');
    await user.clear(description);
    await user.type(description, 'New details');
    await user.click(screen.getByTestId('cloud-issues-edit-save'));
    await waitFor(() =>
      expect(updateIssue).toHaveBeenLastCalledWith(ownerProject.id, sampleIssue.id, {
        description: 'New details',
        revision: 5,
      }),
    );
    expect(screen.getByTestId('cloud-issues-edit-status')).toHaveTextContent('In progress');
    expect(screen.queryByTestId('cloud-issues-conflict')).toBeNull();
  });

  it('shows the comments written meanwhile when a conflict is settled with the latest version', async () => {
    const user = userEvent.setup();
    const comment = {
      id: 'c-1',
      authorId: ownerProject.membershipId,
      body: 'Is the shop open on Sundays?',
      createdAt: '2026-12-23T10:00:00Z',
    };
    const comments = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([comment]);
    const api = createMockCloudApi({
      comments,
      updateIssue: vi.fn().mockRejectedValue(new CloudError(409, 'stale_revision', 'This issue changed.')),
      issue: vi.fn().mockResolvedValue({ ...sampleIssue, title: 'Their edit', status: 'in_progress', revision: 5 }),
    });
    render(
      <ProjectIssues
        api={api}
        project={ownerProject}
        issues={[sampleIssue]}
        onChanged={vi.fn()}
        openIssueId={sampleIssue.id}
      />,
    );
    await waitFor(() => expect(screen.queryByText('Loading comments…')).toBeNull());

    await user.click(await screen.findByTestId('cloud-issues-read-title'));
    await user.type(await screen.findByTestId('cloud-issues-edit-title'), ' now');
    await user.click(screen.getByTestId('cloud-issues-edit-save'));
    await user.click(await screen.findByTestId('cloud-issues-conflict-reload'));

    expect(await screen.findByText('Is the shop open on Sundays?')).toBeInTheDocument();
  });

  it('opens an issue again from outside the list after it was closed', async () => {
    const user = userEvent.setup();
    const api = createMockCloudApi({});
    function Page() {
      const [openIssue, setOpenIssue] = useState<string>();
      return (
        <>
          <button onClick={() => setOpenIssue(sampleIssue.id)}>Needs attention</button>
          <ProjectIssues
            api={api}
            project={ownerProject}
            issues={[sampleIssue]}
            onChanged={vi.fn()}
            openIssueId={openIssue}
            onIssueClose={() => setOpenIssue(undefined)}
          />
        </>
      );
    }
    render(<Page />);

    await user.click(screen.getByText('Needs attention'));
    await user.click(await screen.findByTestId('dialog-close'));
    await waitFor(() => expect(screen.queryByTestId('cloud-issues-detail-dialog')).toBeNull());
    await user.click(screen.getByText('Needs attention'));

    expect(await screen.findByTestId('cloud-issues-detail-dialog')).toBeInTheDocument();
  });
});
