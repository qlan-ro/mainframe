import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ShareDialog } from '../ShareDialog';
import { createPortDouble, createSharesApiDouble, JAMES, makeFrame, OLIVIA, SAM } from './fixtures';

describe('ShareDialog', () => {
  it('shows exact user, assistant, and tool text as plain text and requires explicit audience and review', async () => {
    const user = userEvent.setup();
    const { api, requests } = createSharesApiDouble();
    const double = createPortDouble();
    const onShared = vi.fn();
    const onClose = vi.fn();

    render(
      <ShareDialog
        api={api}
        membershipId={JAMES.membershipId}
        port={double.port}
        chatId="local-chat-secret-42"
        onShared={onShared}
        onClose={onClose}
      />,
    );

    expect(await screen.findByTestId('share-preview-title')).toHaveTextContent('Launch copy');
    expect(screen.getByTestId('share-preview-row-r1')).toHaveTextContent(
      'Draft three headlines using /Users/james/notes.md',
    );
    expect(screen.getByTestId('share-preview-row-r2')).toHaveTextContent(
      'read_file https://internal.example/doc -> "Spring launch"',
    );
    expect(screen.getByTestId('share-preview-row-r3')).toHaveTextContent('1. Launch faster.');
    expect(screen.getByTestId('share-preview-transcript').querySelectorAll('a')).toHaveLength(0);

    const submit = screen.getByTestId('share-submit');
    expect(submit).toBeDisabled();

    await user.click(screen.getByTestId('share-audience-selected'));
    expect(screen.queryByTestId(`share-member-${JAMES.membershipId}`)).toBeNull();
    expect(screen.getByTestId(`share-member-${OLIVIA.membershipId}`)).toBeInTheDocument();
    expect(screen.getByTestId(`share-member-${SAM.membershipId}`)).toBeInTheDocument();

    await user.click(screen.getByTestId('share-review-ack'));
    expect(submit).toBeDisabled();

    await user.click(screen.getByTestId(`share-member-${OLIVIA.membershipId}`));
    expect(submit).toBeEnabled();

    await user.click(submit);

    await waitFor(() => expect(onShared).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(double.share).toHaveBeenCalledWith(
      'local-chat-secret-42',
      'rev-1',
      { audience: 'selected', membershipIds: [OLIVIA.membershipId] },
      expect.any(String),
    );
    expect(JSON.stringify(requests)).not.toContain('local-chat-secret-42');
    expect(requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('reuses requestId on retry and resets review when reloading preview', async () => {
    const user = userEvent.setup();
    const { api } = createSharesApiDouble();
    const double = createPortDouble();
    double.share.mockRejectedValueOnce(new Error('Worker busy')).mockResolvedValueOnce({
      id: 'share-2',
      projectId: 'proj-northwind',
      sourceId: 'branch_123456789012345678901',
      ownerId: JAMES.membershipId,
      revision: 1,
      audience: 'project',
      createdAt: '2026-12-18T12:00:00.000Z',
    });

    const onClose = vi.fn();
    render(
      <ShareDialog api={api} membershipId={JAMES.membershipId} port={double.port} chatId="chat-9" onClose={onClose} />,
    );

    await screen.findByTestId('share-preview-title');
    await user.click(screen.getByTestId('share-audience-project'));
    await user.click(screen.getByTestId('share-review-ack'));
    await user.click(screen.getByTestId('share-submit'));

    expect(await screen.findByTestId('share-submit-error')).toHaveTextContent('Worker busy');
    const firstRequestId = double.share.mock.calls[0]?.[3];

    await user.click(screen.getByTestId('share-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(double.share.mock.calls[1]?.[3]).toBe(firstRequestId);
  });

  it('requires re-acknowledgement after preview reload with a new revision', async () => {
    const user = userEvent.setup();
    const { api } = createSharesApiDouble();
    const double = createPortDouble(makeFrame({ revision: 'rev-1' }));
    double.preview
      .mockResolvedValueOnce(makeFrame({ revision: 'rev-1' }))
      .mockResolvedValueOnce(makeFrame({ revision: 'rev-2', title: 'Launch copy updated' }));

    render(
      <ShareDialog api={api} membershipId={JAMES.membershipId} port={double.port} chatId="chat-9" onClose={vi.fn()} />,
    );

    await screen.findByTestId('share-preview-title');
    await user.click(screen.getByTestId('share-audience-project'));
    await user.click(screen.getByTestId('share-review-ack'));
    expect(screen.getByTestId('share-submit')).toBeEnabled();

    await user.click(screen.getByTestId('share-reload-preview'));
    expect(await screen.findByTestId('share-preview-title')).toHaveTextContent('Launch copy updated');
    expect(screen.getByTestId('share-submit')).toBeDisabled();
  });

  it('recovers from a preview load failure via Retry', async () => {
    const user = userEvent.setup();
    const { api } = createSharesApiDouble();
    const double = createPortDouble();
    double.preview.mockRejectedValueOnce(new Error('Branch unavailable')).mockResolvedValueOnce(makeFrame());

    render(
      <ShareDialog api={api} membershipId={JAMES.membershipId} port={double.port} chatId="chat-9" onClose={vi.fn()} />,
    );

    expect(await screen.findByTestId('share-load-error')).toHaveTextContent('Branch unavailable');
    await user.click(screen.getByTestId('share-load-retry'));
    expect(await screen.findByTestId('share-preview-title')).toHaveTextContent('Launch copy');
  });
});
