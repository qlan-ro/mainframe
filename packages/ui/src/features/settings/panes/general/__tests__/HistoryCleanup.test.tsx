import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useSessionTabsStore } from '@/features/session-tabs/store';
import { HistoryCleanup } from '../HistoryCleanup';

afterEach(() => {
  vi.restoreAllMocks();
  useSessionTabsStore.setState(useSessionTabsStore.getInitialState(), true);
});

it('cancels a preview without deleting and rechecks the open tabs at confirmation', async () => {
  const user = userEvent.setup();
  const calls: { path: string; body: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ path: new URL(String(url)).pathname, body: JSON.parse(String(init?.body)) });
    return Response.json({
      success: true,
      data: { chats: 2, archived: 2, delegated: 0, runs: 0, todos: 0, preview: 'selection' },
    });
  });
  render(
    <>
      <HistoryCleanup port={9999} />
      <ConfirmDialogHost />
    </>,
  );
  expect(calls).toHaveLength(0);
  await user.click(screen.getByTestId('cleanup-preview'));
  expect((await screen.findByRole('alertdialog')).textContent).toContain('2 chats (2 archived)');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls.map((c) => c.path)).toEqual(['/api/cleanup/preview']);
  await user.click(screen.getByTestId('cleanup-preview'));
  useSessionTabsStore.setState({ tabIds: ['just-opened'] });
  await user.click(await screen.findByRole('button', { name: 'Delete history' }));
  expect((await screen.findByRole('status')).textContent).toContain('Deleted 2 chats');
  expect(calls[2]).toMatchObject({
    path: '/api/cleanup/delete',
    body: {
      scope: 'archived',
      days: 90,
      preview: 'selection',
      confirm: true,
      protectedIds: ['just-opened'],
    },
  });
});
