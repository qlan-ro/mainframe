import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FollowDialog } from '../FollowDialog';
import { createPortDouble, createSharesApiDouble, JAMES, makeDetail, makeFrame, OLIVIA } from './fixtures';

describe('FollowDialog', () => {
  it('renders plain-text live updates, purges on offline and revoked, and resumes on reconnect', async () => {
    const detail = makeDetail({ id: 'share-1' });
    const { api } = createSharesApiDouble({ detailById: { 'share-1': detail } });
    const double = createPortDouble();

    render(
      <FollowDialog
        api={api}
        membershipId={OLIVIA.membershipId}
        port={double.port}
        shareId="share-1"
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(double.subscribe).toHaveBeenCalledWith(detail, expect.any(Function)));

    act(() => double.push(makeFrame()));

    expect(screen.getByTestId('follow-title')).toHaveTextContent('Launch copy');
    expect(screen.getByTestId('follow-readonly-badge')).toHaveTextContent('Read-only');
    expect(screen.getByTestId('follow-row-r1')).toHaveTextContent('/Users/james/notes.md');
    expect(screen.getByTestId('follow-transcript').querySelectorAll('a, textarea, input')).toHaveLength(0);
    expect(screen.queryByTestId('follow-stop-sharing')).toBeNull();

    act(() => double.push('offline'));

    expect(screen.getByTestId('follow-offline')).toHaveTextContent('Waiting for the session’s worker');
    expect(screen.queryByTestId('follow-transcript')).toBeNull();
    expect(screen.getByTestId('follow-fork-privately')).toBeDisabled();

    act(() =>
      double.push(
        makeFrame({
          revision: 'rev-2',
          rows: [{ id: 'r1', role: 'assistant', text: 'Reconnected reply', complete: true }],
        }),
      ),
    );
    expect(screen.getByTestId('follow-row-r1')).toHaveTextContent('Reconnected reply');

    act(() => double.push('revoked'));

    expect(screen.getByTestId('follow-revoked')).toHaveTextContent('Sharing ended');
    expect(screen.queryByTestId('follow-transcript')).toBeNull();
    expect(screen.queryByTestId('follow-fork-privately')).toBeNull();
    expect(double.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('allows private fork only when at least one completed turn exists, including mid-stream', async () => {
    const user = userEvent.setup();
    const detail = makeDetail({ id: 'share-1' });
    const { api } = createSharesApiDouble({ detailById: { 'share-1': detail } });
    const double = createPortDouble();
    const onForked = vi.fn();

    render(
      <FollowDialog
        api={api}
        membershipId={OLIVIA.membershipId}
        port={double.port}
        shareId="share-1"
        onForked={onForked}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(double.subscribe).toHaveBeenCalled());

    act(() =>
      double.push(
        makeFrame({
          revision: 'rev-1',
          rows: [{ id: 'r1', role: 'assistant', text: 'Starting…', complete: false }],
        }),
      ),
    );
    expect(screen.getByTestId('follow-fork-privately')).toBeDisabled();

    act(() =>
      double.push(
        makeFrame({
          revision: 'rev-2',
          rows: [
            { id: 'r1', role: 'user', text: 'Give me three headlines.', complete: true },
            { id: 'r2', role: 'assistant', text: '1. First headline…', complete: false },
          ],
        }),
      ),
    );
    expect(screen.getByTestId('follow-streaming-note')).toHaveTextContent('last completed turn');
    expect(screen.getByTestId('follow-fork-privately')).toBeEnabled();

    await user.click(screen.getByTestId('follow-fork-privately'));

    await waitFor(() => expect(double.fork).toHaveBeenCalledWith(detail, 'rev-2'));
    expect(onForked).toHaveBeenCalledWith(detail);
    expect(screen.getByTestId('follow-fork-saved')).toHaveTextContent('Private fork saved.');
  });

  it('reveals neither title nor transcript when Cloud denies access', async () => {
    const { api } = createSharesApiDouble({
      getError: { status: 403, code: 'forbidden', error: 'Secret title should not leak' },
    });
    const double = createPortDouble();

    render(
      <FollowDialog
        api={api}
        membershipId={OLIVIA.membershipId}
        port={double.port}
        shareId="share-denied"
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByTestId('follow-unavailable')).toHaveTextContent('This shared session is unavailable.');
    expect(screen.getByTestId('follow-title')).toHaveTextContent('Shared session');
    expect(double.subscribe).not.toHaveBeenCalled();
  });

  it('lets the owner stop sharing via Cloud API', async () => {
    const user = userEvent.setup();
    const detail = makeDetail({ id: 'share-1', ownerId: JAMES.membershipId, viewerMembershipId: JAMES.membershipId });
    const { api, requests } = createSharesApiDouble({ detailById: { 'share-1': detail } });
    const double = createPortDouble();
    const onRevoked = vi.fn();
    const onClose = vi.fn();

    render(
      <FollowDialog
        api={api}
        membershipId={JAMES.membershipId}
        port={double.port}
        shareId="share-1"
        onRevoked={onRevoked}
        onClose={onClose}
      />,
    );

    await waitFor(() => expect(double.subscribe).toHaveBeenCalled());
    act(() => double.push(makeFrame()));

    await user.click(screen.getByTestId('follow-stop-sharing'));

    await waitFor(() => expect(onRevoked).toHaveBeenCalledWith('share-1'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(requests.some((r) => r.method === 'DELETE' && r.path.endsWith('/shares/share-1'))).toBe(true);
  });
});
