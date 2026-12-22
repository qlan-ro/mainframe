import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudError, type CloudMember, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { TeamSettings } from '../index';
import {
  createMockCloudApi,
  jamesMember,
  memberProject,
  oliviaMember,
  ownerProject,
  sampleInvitation,
} from './fixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TeamSettings', () => {
  it('requires promotion preview listing exact project name/ID and local exclusions before inviting, and cancels cleanly', async () => {
    const user = userEvent.setup();
    const api = createMockCloudApi();
    const onChanged = vi.fn();
    const onPromoted = vi.fn();

    render(
      <TeamSettings
        api={api}
        local={{ id: 'proj-northwind', name: 'Northwind' }}
        project={null}
        onChanged={onChanged}
        onPromoted={onPromoted}
      />,
    );

    await user.click(screen.getByTestId('cloud-team-invite-open'));
    await user.type(screen.getByTestId('cloud-team-invite-email'), 'olivia@example.com');
    await user.click(screen.getByTestId('cloud-team-invite-next'));

    const shared = screen.getByTestId('cloud-team-preview-shared');
    expect(shared).toHaveTextContent('Northwind');
    expect(shared).toHaveTextContent('proj-northwind');
    expect(shared).toHaveTextContent(/future shared work/i);

    const local = screen.getByTestId('cloud-team-preview-local');
    expect(local).toHaveTextContent(/local files/i);
    expect(local).toHaveTextContent(/local tasks/i);
    expect(local).toHaveTextContent(/private drafts/i);
    expect(local).toHaveTextContent(/instructions/i);
    expect(local).toHaveTextContent(/sessions/i);
    expect(local).toHaveTextContent(/credentials/i);

    expect(api.promote).not.toHaveBeenCalled();
    expect(api.invite).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('cloud-team-invite-cancel'));
    expect(api.promote).not.toHaveBeenCalled();
    expect(api.invite).not.toHaveBeenCalled();
    expect(onPromoted).not.toHaveBeenCalled();
  });

  it('retries failed invitation delivery without re-promoting', async () => {
    const user = userEvent.setup();
    const invite = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(503, 'delivery_failed', 'Temporary Cloud outage.'))
      .mockResolvedValueOnce(sampleInvitation);
    const api = createMockCloudApi({ invite });
    const onChanged = vi.fn();
    const onPromoted = vi.fn();

    render(
      <TeamSettings
        api={api}
        local={{ id: 'proj-northwind', name: 'Northwind' }}
        project={null}
        onChanged={onChanged}
        onPromoted={onPromoted}
      />,
    );

    await user.click(screen.getByTestId('cloud-team-invite-open'));
    await user.type(screen.getByTestId('cloud-team-invite-email'), 'olivia@example.com');
    await user.click(screen.getByTestId('cloud-team-invite-next'));
    await user.click(screen.getByTestId('cloud-team-invite-confirm'));

    expect(await screen.findByTestId('cloud-team-invite-error')).toHaveTextContent('Temporary Cloud outage.');
    expect(api.promote).toHaveBeenCalledTimes(1);
    expect(api.promote).toHaveBeenCalledWith({ id: 'proj-northwind', name: 'Northwind' });
    expect(onPromoted).toHaveBeenCalledWith(ownerProject);
    expect(invite).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId('cloud-team-invite-confirm'));
    await waitFor(() => expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull());
    expect(api.promote).toHaveBeenCalledTimes(1);
    expect(invite).toHaveBeenCalledTimes(2);
    expect(invite).toHaveBeenLastCalledWith('proj-northwind', 'olivia@example.com');
    expect(onChanged).toHaveBeenCalled();
  });

  it('supports owner controls: revoke invite, remove member, transfer ownership, delete project, and blocks owner leaving', async () => {
    const user = userEvent.setup();
    const api = createMockCloudApi();
    const onChanged = vi.fn();

    render(
      <TeamSettings
        api={api}
        local={{ id: ownerProject.id, name: ownerProject.name }}
        project={ownerProject}
        onChanged={onChanged}
        onPromoted={vi.fn()}
      />,
    );

    expect(await screen.findByTestId(`cloud-team-member-${oliviaMember.membershipId}`)).toBeVisible();
    expect(screen.getByTestId(`cloud-team-pending-${sampleInvitation.id}`)).toBeVisible();

    await user.click(screen.getByTestId(`cloud-team-revoke-${sampleInvitation.id}`));
    expect(api.revoke).toHaveBeenCalledWith(ownerProject.id, sampleInvitation.id);

    await user.click(screen.getByTestId(`cloud-team-remove-${oliviaMember.membershipId}`));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(api.remove).toHaveBeenCalledWith(ownerProject.id, oliviaMember.membershipId);

    await user.click(screen.getByTestId(`cloud-team-transfer-${oliviaMember.membershipId}`));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(api.transfer).toHaveBeenCalledWith(ownerProject.id, oliviaMember.membershipId);

    await user.click(screen.getByTestId('cloud-team-leave'));
    const leaveDialog = screen.getByTestId('cloud-team-action-dialog');
    expect(within(leaveDialog).getByText(/transfer ownership/i)).toBeVisible();
    expect(within(leaveDialog).queryByTestId('cloud-team-action-confirm')).toBeNull();
    await user.click(screen.getByTestId('cloud-team-action-cancel'));

    await user.click(screen.getByTestId('cloud-team-delete-project'));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(api.deleteProject).toHaveBeenCalledWith(ownerProject.id);
    expect(onChanged).toHaveBeenCalled();
  });

  it('allows non-owner members to leave without requesting owner-only pending invitations', async () => {
    const user = userEvent.setup();
    const api = createMockCloudApi();
    const onChanged = vi.fn();

    render(
      <TeamSettings
        api={api}
        local={{ id: memberProject.id, name: memberProject.name }}
        project={memberProject}
        onChanged={onChanged}
        onPromoted={vi.fn()}
      />,
    );

    expect(await screen.findByTestId(`cloud-team-member-${jamesMember.membershipId}`)).toBeVisible();
    expect(api.pending).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cloud-team-invite-open')).toBeNull();
    expect(screen.queryByTestId('cloud-team-delete-project')).toBeNull();

    await user.click(screen.getByTestId('cloud-team-leave'));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(api.remove).toHaveBeenCalledWith(memberProject.id, memberProject.membershipId);
    expect(onChanged).toHaveBeenCalled();
  });

  it('ignores in-flight roster responses from a previous project when switching scope', async () => {
    let resolveFirst!: (members: CloudMember[]) => void;
    const firstMembers = new Promise<CloudMember[]>((resolve) => {
      resolveFirst = resolve;
    });
    const studioProject: CloudProject = {
      id: 'proj-studio',
      name: 'Studio',
      membershipId: 'mem-studio-owner',
      role: 'owner',
      coordinatorName: null,
      coordinatorRevision: 0,
    };
    const studioMember: CloudMember = {
      id: 'user-sam',
      email: 'sam@example.com',
      name: 'Sam',
      membershipId: 'mem-studio-owner',
      role: 'owner',
    };
    const api = createMockCloudApi({
      members: vi.fn((id: string) => (id === ownerProject.id ? firstMembers : Promise.resolve([studioMember]))),
      pending: vi.fn().mockResolvedValue([]),
    });

    const view = render(
      <TeamSettings
        api={api}
        local={{ id: ownerProject.id, name: ownerProject.name }}
        project={ownerProject}
        onChanged={vi.fn()}
        onPromoted={vi.fn()}
      />,
    );

    view.rerender(
      <TeamSettings
        api={api}
        local={{ id: studioProject.id, name: studioProject.name }}
        project={studioProject}
        onChanged={vi.fn()}
        onPromoted={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Sam/)).toBeVisible();
    resolveFirst([jamesMember, oliviaMember]);
    await waitFor(() => {
      expect(screen.queryByText(/Olivia/)).toBeNull();
      expect(screen.getByText(/Sam/)).toBeVisible();
    });
  });
});

it('refreshes the open roster when another member leaves between Cloud snapshots', async () => {
  const api = createMockCloudApi();
  const props = { api, local: ownerProject, onChanged: vi.fn(), onPromoted: vi.fn() };
  const view = render(<TeamSettings {...props} project={ownerProject} />);
  expect(await screen.findByTestId('cloud-team-member-mem-olivia')).toBeVisible();
  vi.mocked(api.members).mockResolvedValue([jamesMember]);
  view.rerender(<TeamSettings {...props} project={{ ...ownerProject }} />);
  await waitFor(() => expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull());
  expect(screen.getByText('james@example.com')).toBeVisible();
});

it('shows the shared project and existing work to a new owner inviting from a separate workspace', async () => {
  const user = userEvent.setup();
  const api = createMockCloudApi();
  const local = { id: 'my-local-copy', name: 'Private folder' };
  render(<TeamSettings api={api} local={local} project={ownerProject} onChanged={vi.fn()} onPromoted={vi.fn()} />);
  await user.click(await screen.findByTestId('cloud-team-invite-open'));
  await user.type(screen.getByTestId('cloud-team-invite-email'), 'reader@example.com');
  await user.click(screen.getByTestId('cloud-team-invite-next'));
  const dialog = screen.getByTestId('cloud-team-invite-dialog');
  expect(dialog).toHaveTextContent(ownerProject.id);
  expect(dialog).toHaveTextContent(ownerProject.name);
  expect(dialog).not.toHaveTextContent(/my-local-copy|private folder|promotion/i);
  expect(dialog).toHaveTextContent(/published artifacts/i);
  expect(dialog).toHaveTextContent(/separate access/i);
  expect(dialog).toHaveTextContent(/automatically.*project-wide workers.*shared bot conversations/i);
  await user.click(screen.getByTestId('cloud-team-invite-confirm'));
  await waitFor(() => expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull());
  expect(api.invite).toHaveBeenCalledWith(ownerProject.id, 'reader@example.com');
});
