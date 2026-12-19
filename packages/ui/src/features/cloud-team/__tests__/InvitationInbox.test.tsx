import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { InvitationInbox } from '../index';
import { createMockCloudApi, memberProject, sampleInvitation } from './fixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('InvitationInbox', () => {
  it('shows empty state when there are no pending invitations', () => {
    const api = createMockCloudApi();
    render(<InvitationInbox api={api} invitations={[]} onChanged={vi.fn()} onJoined={vi.fn()} />);
    expect(screen.getByTestId('cloud-team-invitations-empty')).toHaveTextContent('No pending invitations.');
  });

  it('accepts an invitation and notifies parent with the joined project', async () => {
    const user = userEvent.setup();
    const api = createMockCloudApi();
    const onChanged = vi.fn();
    const onJoined = vi.fn();

    render(<InvitationInbox api={api} invitations={[sampleInvitation]} onChanged={onChanged} onJoined={onJoined} />);

    expect(screen.getByText('Northwind')).toBeVisible();
    await user.click(screen.getByTestId(`cloud-team-invitation-${sampleInvitation.id}-accept`));

    expect(api.accept).toHaveBeenCalledWith(sampleInvitation.id);
    expect(onJoined).toHaveBeenCalledWith(memberProject);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('declines an invitation and reports expired or revoked errors inline', async () => {
    const user = userEvent.setup();
    const expired = { ...sampleInvitation, id: 'inv-expired', projectName: 'Old Project' };
    const api = createMockCloudApi({
      accept: vi.fn().mockRejectedValue(new CloudError(410, 'invitation_expired', 'This invitation expired.')),
    });
    const onChanged = vi.fn();
    const onJoined = vi.fn();

    render(
      <InvitationInbox api={api} invitations={[sampleInvitation, expired]} onChanged={onChanged} onJoined={onJoined} />,
    );

    await user.click(screen.getByTestId(`cloud-team-invitation-${sampleInvitation.id}-decline`));
    expect(api.decline).toHaveBeenCalledWith(sampleInvitation.id);
    expect(onChanged).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId(`cloud-team-invitation-${expired.id}-accept`));
    expect(await screen.findByTestId(`cloud-team-invitation-${expired.id}-error`)).toHaveTextContent(
      'This invitation expired.',
    );
    expect(onJoined).not.toHaveBeenCalled();
  });
});
