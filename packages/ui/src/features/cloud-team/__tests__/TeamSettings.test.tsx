import type { ComponentProps } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudError, type CloudMember, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { TeamSettings } from '../index';
import {
  createMockCloudApi,
  createMockLinks,
  invitationUrl,
  jamesMember,
  memberProject,
  oliviaMember,
  ownerProject,
  pendingLink,
} from './fixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const local = { id: ownerProject.id, name: ownerProject.name };

function setup(overrides: Partial<ComponentProps<typeof TeamSettings>> = {}) {
  const cloud = { api: createMockCloudApi(), links: createMockLinks() };
  const props = { cloud, local, project: ownerProject, onChanged: vi.fn(), onPromoted: vi.fn(), ...overrides };
  const user = userEvent.setup();
  const view = render(<TeamSettings {...props} />);
  return { cloud, props, user, view };
}

async function choose(user: ReturnType<typeof userEvent.setup>, menu: string, item: string) {
  await user.click(await screen.findByTestId(menu));
  await user.click(await screen.findByTestId(item));
}

describe('inviting', () => {
  it('reviews what is shared before a local project moves to Cloud, and cancelling changes nothing', async () => {
    const { cloud, props, user } = setup({ project: null });
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    const shared = screen.getByTestId('cloud-team-preview-shared');
    expect(shared).toHaveTextContent('Northwind');
    expect(shared).toHaveTextContent('proj-northwind');
    const kept = screen.getByTestId('cloud-team-preview-local');
    for (const item of [/local files/i, /local tasks/i, /private drafts/i, /sessions/i, /credentials/i])
      expect(kept).toHaveTextContent(item);
    await user.click(screen.getByTestId('cloud-team-invite-cancel'));
    expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull();
    expect(cloud.api.promote).not.toHaveBeenCalled();
    expect(cloud.links.create).not.toHaveBeenCalled();
    expect(props.onPromoted).not.toHaveBeenCalled();
  });

  it('creates a link once, copies it and shows when it expires', async () => {
    const { user, props } = setup();
    await user.click(await screen.findByTestId('cloud-team-invite-open'));
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-link')).toHaveValue(invitationUrl);
    expect(screen.getByTestId('cloud-team-invite-dialog')).toHaveTextContent(/works once and expires Dec 30/i);
    await user.click(screen.getByTestId('cloud-team-invite-copy'));
    expect(await navigator.clipboard.readText()).toBe(invitationUrl);
    expect(props.onChanged).toHaveBeenCalled();
    await user.click(screen.getByTestId('cloud-team-invite-done'));
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    expect(screen.queryByTestId('cloud-team-invite-link')).toBeNull();
  });

  it('retries a failed link without moving the project to Cloud twice', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(503, 'unavailable', 'Temporary Cloud outage.'))
      .mockResolvedValueOnce({ ...pendingLink, url: invitationUrl });
    const cloud = { api: createMockCloudApi(), links: createMockLinks({ create }) };
    const { props, user } = setup({ cloud, project: null });
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-error')).toHaveTextContent('Temporary Cloud outage.');
    expect(props.onPromoted).toHaveBeenCalledWith(ownerProject);
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-link')).toBeVisible();
    expect(cloud.api.promote).toHaveBeenCalledOnce();
  });

  it('describes the shared project, not the local copy it is opened from', async () => {
    const { user } = setup({ local: { id: 'my-local-copy', name: 'Private folder' } });
    await user.click(await screen.findByTestId('cloud-team-invite-open'));
    const dialog = screen.getByTestId('cloud-team-invite-dialog');
    expect(dialog).toHaveTextContent(ownerProject.id);
    expect(dialog).not.toHaveTextContent(/my-local-copy|private folder/i);
    expect(dialog).toHaveTextContent(/automatically.*project-wide workers.*shared bot conversations/i);
  });
});

describe('managing people', () => {
  it.each([
    ['remove a member', 'cloud-team-manage-mem-olivia', 'cloud-team-remove-mem-olivia', /Forks they made stay theirs/],
    ['make someone the owner', 'cloud-team-manage-mem-olivia', 'cloud-team-transfer-mem-olivia', /You stay a member/],
    ['withdraw a link', 'cloud-team-pending-inv-1-manage', 'cloud-team-withdraw-inv-1', /stops working/],
  ])('asks before it can %s, and cancelling changes nothing', async (_, menu, item, consequence) => {
    const { cloud, user, props } = setup();
    await choose(user, menu, item);
    expect(screen.getByTestId('cloud-team-action-dialog')).toHaveTextContent(consequence);
    await user.click(screen.getByTestId('cloud-team-action-cancel'));
    for (const change of [cloud.api.remove, cloud.api.transfer, cloud.links.withdraw])
      expect(change).not.toHaveBeenCalled();
    await choose(user, menu, item);
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    await waitFor(() => expect(screen.queryByTestId('cloud-team-action-dialog')).toBeNull());
    expect(props.onChanged).toHaveBeenCalledOnce();
  });

  it('drops a removed member and a withdrawn link from the list', async () => {
    const { cloud, user } = setup();
    vi.mocked(cloud.api.remove).mockImplementation(async (_, member) => {
      vi.mocked(cloud.api.members).mockResolvedValue(
        [jamesMember, oliviaMember].filter((m) => m.membershipId !== member),
      );
      return null;
    });
    vi.mocked(cloud.links.withdraw).mockImplementation(async (_, id) => {
      vi.mocked(cloud.links.list).mockResolvedValue([pendingLink].filter((link) => link.id !== id));
      return null;
    });
    await choose(user, 'cloud-team-manage-mem-olivia', 'cloud-team-remove-mem-olivia');
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    await waitFor(() => expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull());
    expect(screen.getByTestId('cloud-team-member-mem-james')).toHaveTextContent('James (you)Owner');
    await choose(user, 'cloud-team-pending-inv-1-manage', 'cloud-team-withdraw-inv-1');
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    await waitFor(() => expect(screen.queryByTestId('cloud-team-pending-inv-1')).toBeNull());
  });

  it('keeps the dialog open with the reason when a change fails', async () => {
    const { cloud, user } = setup();
    vi.mocked(cloud.api.deleteProject).mockRejectedValue(new CloudError(503, 'unavailable', 'Cloud is busy.'));
    await user.click(await screen.findByTestId('cloud-team-delete-project'));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(await screen.findByTestId('cloud-team-action-error')).toHaveTextContent('Cloud is busy.');
  });

  it('makes the owner hand over the project before leaving', async () => {
    setup();
    const row = await screen.findByTestId('cloud-team-leave-row');
    expect(row).toHaveTextContent('Make another member the owner before you leave.');
    expect(within(row).getByTestId('cloud-team-leave')).toBeDisabled();
  });

  it('lets a member leave and offers no owner controls', async () => {
    const { cloud, user, props } = setup({ project: memberProject });
    expect(await screen.findByTestId('cloud-team-member-mem-james')).toBeVisible();
    for (const id of ['cloud-team-invite-open', 'cloud-team-delete-project', 'cloud-team-manage-mem-james'])
      expect(screen.queryByTestId(id)).toBeNull();
    expect(cloud.links.list).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('cloud-team-leave'));
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(cloud.api.remove).toHaveBeenCalledWith(memberProject.id, memberProject.membershipId);
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled());
  });
});

describe('the roster', () => {
  it('ignores a late answer from a project that is no longer shown', async () => {
    let resolveFirst!: (members: CloudMember[]) => void;
    const first = new Promise<CloudMember[]>((resolve) => {
      resolveFirst = resolve;
    });
    const studio: CloudProject = { ...ownerProject, id: 'proj-studio', name: 'Studio', membershipId: 'mem-studio' };
    const sam: CloudMember = { ...jamesMember, id: 'user-sam', name: 'Sam', membershipId: 'mem-studio' };
    const api = createMockCloudApi({ members: vi.fn((id) => (id === studio.id ? Promise.resolve([sam]) : first)) });
    const { props, view } = setup({ cloud: { api, links: createMockLinks() } });
    view.rerender(<TeamSettings {...props} project={studio} />);
    expect(await screen.findByText(/Sam/)).toBeVisible();
    resolveFirst([jamesMember, oliviaMember]);
    await first;
    expect(screen.queryByText(/Olivia/)).toBeNull();
    expect(screen.getByText(/Sam/)).toBeVisible();
  });

  it('refreshes when another member leaves between Cloud snapshots', async () => {
    const { cloud, props, view } = setup();
    expect(await screen.findByTestId('cloud-team-member-mem-olivia')).toBeVisible();
    vi.mocked(cloud.api.members).mockResolvedValue([jamesMember]);
    view.rerender(<TeamSettings {...props} project={{ ...ownerProject }} />);
    await waitFor(() => expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull());
  });
});
