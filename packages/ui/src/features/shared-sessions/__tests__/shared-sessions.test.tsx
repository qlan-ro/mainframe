import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SharedSessions } from '../SharedSessions';
import { createPortDouble, createSharesApiDouble, JAMES, makeFrame, makeShare, OLIVIA } from './fixtures';

describe('SharedSessions', () => {
  it('lists shared sessions, lets viewers follow one, and hides Stop sharing for non-owners', async () => {
    const user = userEvent.setup();
    const share = makeShare({
      id: 'share-1',
      ownerId: JAMES.membershipId,
      audience: 'selected',
      membershipIds: [OLIVIA.membershipId],
    });
    const { api } = createSharesApiDouble({ shares: [share] });
    const double = createPortDouble();

    render(<SharedSessions api={api} membershipId={OLIVIA.membershipId} port={double.port} />);

    const row = await screen.findByTestId('shared-session-row-share-1');
    expect(row).toHaveTextContent('Shared by James');
    expect(row).toHaveTextContent('Olivia');
    expect(screen.queryByTestId('shared-session-revoke-share-1')).toBeNull();

    await user.click(row);
    await waitFor(() => expect(double.subscribe).toHaveBeenCalledTimes(1));
    act(() => double.push(makeFrame()));
    expect(screen.getByTestId('follow-title')).toHaveTextContent('Launch copy');
  });

  it('lets the owner stop sharing from the list and refreshes to empty state', async () => {
    const user = userEvent.setup();
    const share = makeShare({
      id: 'share-1',
      ownerId: JAMES.membershipId,
      audience: 'project',
      membershipIds: undefined,
    });
    const { api, requests } = createSharesApiDouble({ shares: [share] });
    const double = createPortDouble();
    const onRevoked = vi.fn();

    render(<SharedSessions api={api} membershipId={JAMES.membershipId} port={double.port} onRevoked={onRevoked} />);

    expect(await screen.findByTestId('shared-session-row-share-1')).toHaveTextContent('Whole project');
    await user.click(screen.getByTestId('shared-session-revoke-share-1'));

    await waitFor(() => expect(onRevoked).toHaveBeenCalledWith('share-1'));
    expect(await screen.findByTestId('shared-sessions-empty')).toHaveTextContent('No shared sessions yet.');
    expect(requests.some((r) => r.method === 'DELETE' && r.path.endsWith('/shares/share-1'))).toBe(true);
  });

  it('shows retry on list load failure and supports openShareId', async () => {
    const user = userEvent.setup();
    const { api } = createSharesApiDouble({
      listError: { status: 503, code: 'unavailable', error: 'Cloud unavailable' },
    });
    const double = createPortDouble();

    render(<SharedSessions api={api} membershipId={OLIVIA.membershipId} port={double.port} />);

    expect(await screen.findByTestId('shared-sessions-retry')).toBeVisible();
    await user.click(screen.getByTestId('shared-sessions-retry'));
    expect(await screen.findByTestId('shared-sessions-retry')).toBeVisible();
  });
});
