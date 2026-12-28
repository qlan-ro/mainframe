import { DeleteRow } from '../DeleteSharedProject';
import type { ComponentProps } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudError, type CloudMember, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { makeWaiting } from '../../shared-sessions/__tests__/fixtures';
import { TeamSettings } from '../TeamSettings';
import {
  createMockCloudApi,
  invitationUrl,
  jamesMember,
  memberProject,
  oliviaMember,
  ownerProject,
  pendingLink,
} from './fixtures';

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

const local = { id: ownerProject.id, name: ownerProject.name };

function setup(overrides: Partial<ComponentProps<typeof TeamSettings>> = {}) {
  const api = createMockCloudApi();
  const props = { api, local, project: ownerProject, onChanged: vi.fn(), onPromoted: vi.fn(), ...overrides };
  const user = userEvent.setup();
  const view = render(<TeamSettings {...props} />);
  return { api, props, user, view };
}

async function choose(user: ReturnType<typeof userEvent.setup>, menu: string, item: string) {
  await user.click(await screen.findByTestId(menu));
  await user.click(await screen.findByTestId(item));
}

describe('inviting', () => {
  it('reviews what is shared before a local project moves to Cloud, and cancelling changes nothing', async () => {
    const { api, props, user } = setup({ project: null });
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    const shared = screen.getByTestId('cloud-team-preview-shared');
    expect(shared).toHaveTextContent('Northwind');
    expect(shared).not.toHaveTextContent('proj-northwind');
    const kept = screen.getByTestId('cloud-team-preview-local');
    for (const item of [/folders and files/i, /tasks you already have/i, /drafts/i, /sessions/i, /credentials/i])
      expect(kept).toHaveTextContent(item);
    const dialog = screen.getByTestId('cloud-team-invite-dialog');
    expect(dialog).toHaveTextContent('Northwind moves to Mainframe Cloud');
    expect(dialog).toHaveTextContent('You can’t move it back later.');
    await user.click(screen.getByTestId('cloud-team-invite-cancel'));
    expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull();
    expect(api.promote).not.toHaveBeenCalled();
    expect(api.invite).not.toHaveBeenCalled();
    expect(props.onPromoted).not.toHaveBeenCalled();
  });

  it('creates a link once, copies it and shows when it expires', async () => {
    const { user, props } = setup({ project: null });
    await user.click(await screen.findByTestId('cloud-team-invite-open'));
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-link')).toHaveValue(invitationUrl);
    expect(screen.getByTestId('cloud-team-invite-dialog')).toHaveTextContent(/works once and expires Dec 30/i);
    const clickOutside = () => user.click(document.querySelector('[data-slot=dialog-overlay]')!);
    await clickOutside();
    expect(screen.getByTestId('cloud-team-invite-link')).toBeVisible();
    await user.click(screen.getByTestId('cloud-team-invite-copy'));
    expect(await navigator.clipboard.readText()).toBe(invitationUrl);
    expect(props.onChanged).toHaveBeenCalled();
    await clickOutside();
    expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull();
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    expect(screen.queryByTestId('cloud-team-invite-link')).toBeNull();
  });

  it('retries a failed link without moving the project to Cloud twice', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new CloudError(503, 'unavailable', 'Temporary Cloud outage.'))
      .mockResolvedValueOnce({ ...pendingLink, link: invitationUrl });
    const api = createMockCloudApi({ invite: create });
    const { props, user } = setup({ api, project: null });
    await user.click(screen.getByTestId('cloud-team-invite-open'));
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-error')).toHaveTextContent('Temporary Cloud outage.');
    expect(props.onPromoted).toHaveBeenCalledWith(ownerProject);
    await user.click(screen.getByTestId('cloud-team-invite-create'));
    expect(await screen.findByTestId('cloud-team-invite-link')).toBeVisible();
    expect(api.promote).toHaveBeenCalledOnce();
  });

  it('forgets a used link when the list refreshes', async () => {
    const { user, api, props, view } = setup();
    await user.click(await screen.findByTestId('cloud-team-invite-open'));
    expect(await screen.findByTestId('cloud-team-copy-inv-1')).toHaveTextContent('Link copied');
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
    vi.mocked(api.pending).mockResolvedValueOnce([]);
    view.rerender(<TeamSettings {...props} project={{ ...ownerProject }} />);
    await waitFor(() => expect(screen.queryByTestId('cloud-team-pending-inv-1')).toBeNull());
    view.rerender(<TeamSettings {...props} project={{ ...ownerProject }} />);
    await user.click(await screen.findByTestId('cloud-team-pending-inv-1-manage'));
    expect(await screen.findByRole('menuitem', { name: 'Replace link' })).toBeVisible();
    expect(screen.queryByTestId('cloud-team-copy-inv-1')).toBeNull();
  });

  it('replaces a lost link from its row, which says the last day and keeps the name', async () => {
    const api = createMockCloudApi();
    vi.mocked(api.pending).mockResolvedValue([{ ...pendingLink, id: 'inv-lost' }]);
    const { user } = setup({ api });
    const next = { ...pendingLink, id: 'inv-2', expiresAt: '2027-01-02T12:00:00Z' };
    vi.mocked(api.invite).mockImplementation(async () => {
      vi.mocked(api.pending).mockResolvedValue([next]);
      return { ...next, link: invitationUrl, proof: '' };
    });
    const row = await screen.findByTestId('cloud-team-pending-inv-lost');
    expect(row).toHaveTextContent(/^Invitation linkExpires Dec 30$/);
    await user.type(screen.getByTestId('cloud-team-pending-inv-lost-name'), 'Dana');
    await choose(user, 'cloud-team-pending-inv-lost-manage', 'cloud-team-replace-inv-lost');
    expect(await screen.findByTestId('cloud-team-pending-inv-2')).toHaveTextContent('Expires Jan 2');
    expect(screen.getByTestId('cloud-team-pending-inv-2-name')).toHaveValue('Dana');
    expect(api.revoke).toHaveBeenCalledExactlyOnceWith(ownerProject.id, 'inv-lost');
    expect(await navigator.clipboard.readText()).toBe(invitationUrl);
  });

  it('copies a pending link again after reopening without creating another', async () => {
    const { user, api, view, props } = setup();
    await user.click(await screen.findByTestId('cloud-team-invite-open'));
    view.unmount();
    await navigator.clipboard.writeText('');
    render(<TeamSettings {...props} />);
    await user.click(await screen.findByTestId('cloud-team-copy-inv-1'));
    expect(await navigator.clipboard.readText()).toBe(invitationUrl);
    expect(api.invite).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('cloud-team-invite-dialog')).toBeNull();
    await user.type(await screen.findByTestId('cloud-team-pending-inv-1-name'), 'Alex');
    await choose(user, 'cloud-team-pending-inv-1-manage', 'cloud-team-withdraw-inv-1');
    expect(await screen.findByRole('alertdialog')).toHaveAccessibleName('Withdraw the invitation for Alex?');
  });
});

describe('managing people', () => {
  it.each([
    [
      'remove a member',
      'cloud-team-manage-mem-olivia',
      'cloud-team-remove-mem-olivia',
      /Forks they made stay theirs.*All pending invitation links stop working/,
    ],
    ['make someone the owner', 'cloud-team-manage-mem-olivia', 'cloud-team-transfer-mem-olivia', /You stay a member/],
    ['withdraw a link', 'cloud-team-pending-inv-1-manage', 'cloud-team-withdraw-inv-1', /stops working/],
  ])('asks before it can %s, and cancelling changes nothing', async (_, menu, item, consequence) => {
    const { api, user, props } = setup();
    await choose(user, menu, item);
    expect(screen.getByTestId('cloud-team-action-dialog')).toHaveTextContent(consequence);
    await user.click(screen.getByTestId('cloud-team-action-cancel'));
    for (const change of [api.remove, api.transfer, api.revoke]) expect(change).not.toHaveBeenCalled();
    await choose(user, menu, item);
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    await waitFor(() => expect(screen.queryByTestId('cloud-team-action-dialog')).toBeNull());
    expect(props.onChanged).toHaveBeenCalledOnce();
  });

  it('drops a removed member and a withdrawn link from the list', async () => {
    const { api, user } = setup();
    vi.mocked(api.remove).mockImplementation(async (_, member) => {
      vi.mocked(api.members).mockResolvedValue([jamesMember, oliviaMember].filter((m) => m.membershipId !== member));
      return null;
    });
    vi.mocked(api.revoke).mockImplementation(async (_, id) => {
      vi.mocked(api.pending).mockResolvedValue([pendingLink].filter((link) => link.id !== id));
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
    const api = createMockCloudApi();
    const user = userEvent.setup();
    render(<DeleteRow api={api} project={ownerProject} />);
    vi.mocked(api.deleteProject).mockRejectedValue(new CloudError(503, 'unavailable', 'Cloud is busy.'));
    await user.click(await screen.findByTestId('cloud-team-delete-project'));
    expect(screen.getByTestId('cloud-team-action-dialog')).toHaveTextContent('You can’t share this project again.');
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(await screen.findByTestId('cloud-team-action-error')).toHaveTextContent('Cloud is busy.');
  });

  it('retries leaving without transferring ownership again', async () => {
    const { user, api, props } = setup();
    vi.mocked(api.remove).mockRejectedValueOnce(new Error('Offline'));
    await choose(user, 'cloud-team-self', 'cloud-team-leave');
    await user.click(screen.getByRole('combobox', { name: 'New owner' }));
    await user.click(await screen.findByRole('option', { name: 'Olivia' }));
    await user.click(screen.getByRole('button', { name: 'Make owner and leave' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Olivia now owns Northwind');
    expect(props.onChanged).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Retry leaving' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.transfer).toHaveBeenCalledOnce();
    expect(api.transfer).toHaveBeenCalledWith(ownerProject.id, oliviaMember.membershipId);
    expect(api.remove).toHaveBeenCalledTimes(2);
    expect(props.onChanged).toHaveBeenCalledOnce();
  });

  it('keeps deletion in General and hides Leave for a sole owner', async () => {
    setup({ api: createMockCloudApi({ members: vi.fn().mockResolvedValue([jamesMember]) }) });
    await screen.findByTestId('cloud-team-member-mem-james');
    expect(screen.queryByTestId('cloud-team-self')).toBeNull();
    expect(screen.queryByTestId('cloud-team-delete-project')).toBeNull();
  });

  it('lets a member leave and offers no owner controls', async () => {
    const { api, user, props } = setup({ project: memberProject });
    expect(await screen.findByTestId('cloud-team-member-mem-james')).toBeVisible();
    for (const id of ['cloud-team-invite-open', 'cloud-team-delete-project', 'cloud-team-manage-mem-james'])
      expect(screen.queryByTestId(id)).toBeNull();
    expect(api.pending).not.toHaveBeenCalled();
    await choose(user, 'cloud-team-self', 'cloud-team-leave');
    await user.click(screen.getByTestId('cloud-team-action-confirm'));
    expect(api.remove).toHaveBeenCalledWith(memberProject.id, memberProject.membershipId);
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
    const { props, view } = setup({ api });
    view.rerender(<TeamSettings {...props} project={studio} />);
    expect(await screen.findByText(/Sam/)).toBeVisible();
    resolveFirst([jamesMember, oliviaMember]);
    await first;
    expect(screen.queryByText(/Olivia/)).toBeNull();
    expect(screen.getByText(/Sam/)).toBeVisible();
  });

  it('refreshes when another member leaves between Cloud snapshots', async () => {
    const { api, props, view } = setup();
    expect(await screen.findByTestId('cloud-team-member-mem-olivia')).toBeVisible();
    vi.mocked(api.members).mockResolvedValue([jamesMember]);
    view.rerender(<TeamSettings {...props} project={{ ...ownerProject }} />);
    await waitFor(() => expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull());
  });
});

it('shows a member’s new device on their own row, and keeps the question open when trusting fails', async () => {
  const peer = makeWaiting({ userId: oliviaMember.id });
  const trust = vi.fn(async () => Promise.reject(new Error('offline')));
  const { user } = setup({ devices: { waiting: [peer], trust } });
  const row = await screen.findByTestId('device-waiting-mem-olivia');
  expect(row).toHaveTextContent('Olivia’s new device can’t open your shared session until you trust it.');
  expect(screen.getAllByTestId(/^device-waiting-/)).toHaveLength(1);
  await user.click(screen.getByTestId('device-check-mem-olivia'));
  await user.click(screen.getByTestId('device-trust-confirm'));
  expect(await screen.findByTestId('device-trust-error')).toBeVisible();
  expect(trust).toHaveBeenCalledWith(peer);
  await user.click(screen.getByTestId('device-trust-cancel'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('only shows the code when the other person is the one who has to compare it', async () => {
  const peer = makeWaiting({ userId: oliviaMember.id, trusted: true });
  const { user } = setup({ devices: { waiting: [peer], trust: vi.fn() } });
  expect(await screen.findByTestId('device-waiting-mem-olivia')).toHaveTextContent('Olivia has to compare a code');
  await user.click(screen.getByTestId('device-check-mem-olivia'));
  expect(screen.getByTestId('device-code')).toHaveTextContent('10000');
  expect(screen.queryByRole('button', { name: 'Trust this device' })).toBeNull();
});
