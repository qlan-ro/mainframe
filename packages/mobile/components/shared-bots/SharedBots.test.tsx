import { Stack, openRow, route, signIn, stored, world } from './__tests__/fixture';
import { setStringAsync } from 'expo-clipboard';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Alert, Linking } from 'react-native';
import { CLOUD } from '../../lib/cloud/__tests__/fake-auth';

it('connects Cloud through device sign-in without touching personal workers, and clears it on sign-out', async () => {
  const open = vi.spyOn(Linking, 'openURL');
  const view = render(<Stack />);
  expect(await screen.findByText('Private garden')).toBeVisible();
  expect(world.cloud.state.calls).toHaveLength(0);
  fireEvent.click(screen.getByText('Sign in to Mainframe Cloud'));
  fireEvent.click(await screen.findByRole('button', { name: 'Open sign-in page' }));
  await waitFor(() => expect(open).toHaveBeenCalledWith(`${CLOUD}/device`));
  expect(setStringAsync).toHaveBeenCalledWith(screen.getByTestId('cloud-sign-in-code').textContent);
  fireEvent.click(await screen.findByText('Garden', undefined, { timeout: 3000 }));
  view.rerender(<Stack />);
  expect(
    await screen.findByRole(
      'button',
      { name: /^Garden, Atlas, Shared bot · Start your conversation/ },
      { timeout: 3000 },
    ),
  ).toBeVisible();
  expect(screen.getByText('Shared')).toBeVisible();
  expect(JSON.stringify(stored.writes)).not.toMatch(/access-|ticket-/);
  fireEvent.click(screen.getByText('Sign out'));
  expect(screen.queryByText('Shared')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
  await waitFor(() => expect(world.cloud.state.auth.refresh).toBe(''));
  fireEvent.click(screen.getByTestId('nav-bar-back'));
  view.rerender(<Stack />);
  expect(screen.getByText('Private garden')).toBeVisible();
  route.params = { projectId: 'garden', membershipId: 'm-james', botId: 'atlas' };
  view.rerender(<Stack />);
  expect(screen.getByText('Sign in to Mainframe Cloud from Settings to open shared bots.')).toBeVisible();
});

it('does not offer to start a conversation on a worker that did not answer', async () => {
  world.cloud.state.botOffline = true;
  await signIn();
  expect(await screen.findByRole('button', { name: /^Garden, Atlas, Offline · Shared bot$/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Start your conversation/ })).toBeNull();
});

it('shows a chat someone handed over, and declines it', async () => {
  const offer = { projectId: 'garden', ownerId: 'm-olivia', recipientId: 'm-james', title: 'Fix the pump' };
  world.cloud.state.offers = [
    { ...offer, id: 'o1', status: 'pending' },
    { ...offer, id: 'o2', status: 'pending', title: 'Not mine', recipientId: 'm-olivia' },
  ] as typeof world.cloud.state.offers;
  const alert = vi.spyOn(Alert, 'alert');
  await signIn(false);
  expect(await screen.findByText('Needs you')).toBeVisible();
  expect(screen.getAllByText('Fix the pump')).toHaveLength(2);
  await openRow(/^Garden, Fix the pump, From Olivia$/);
  expect(screen.queryByText('Not mine')).toBeNull();
  const [title, message, buttons] = alert.mock.lastCall as unknown as [
    string,
    string,
    { text: string; onPress?: () => void }[],
  ];
  expect(title).toBe('Fix the pump');
  expect(message).toBe('Olivia handed you this chat. To take it over, open Mainframe on your computer.');
  buttons.find(({ text }) => text === 'Decline')?.onPress?.();
  await waitFor(() => expect(screen.queryByText('Fix the pump')).toBeNull());
  expect(world.cloud.state.offers[0]?.status).toBe('declined');
});

it('distinguishes shared bots by worker and shows why my conversation waits', async () => {
  world.cloud.state.otherBots = [
    { id: 'other', projectId: 'garden', name: 'Atlas', workerId: 'w2', workerName: 'Laptop' },
  ];
  world.cloud.state.sessions = [
    {
      id: 'mine',
      membershipId: 'm-james',
      kind: 'direct',
      updatedAt: '2026-12-19T10:00:00Z',
      waiting: true,
      waitingReason: 'plan',
      running: true,
      rows: [],
    },
  ];
  const view = await signIn(false);
  await waitFor(() => expect(screen.getAllByTestId('active-atlas')).toHaveLength(2));
  for (const row of screen.getAllByTestId('active-atlas')) {
    expect(row).toHaveTextContent('Plan');
    expect(row).toHaveTextContent('Studio Server');
  }
  fireEvent.click(screen.getByText('Garden'));
  view.rerender(<Stack />);
  expect(await screen.findByTestId('shared-bot-garden-other')).toHaveTextContent('Laptop');
  await waitFor(() => expect(screen.getByTestId('shared-bot-garden-atlas')).toHaveTextContent('Plan'));
  expect(screen.getByTestId('shared-bot-garden-atlas')).toHaveTextContent('Studio Server');
});

it('names both workers when a local and a Cloud bot share the same name', async () => {
  world.linked = true;
  world.cloud.state.otherBots = [
    { id: 'other', projectId: 'garden', name: 'Iris', workerId: 'w2', workerName: 'Laptop' },
  ];
  await signIn();
  expect(await screen.findByTestId('shared-bot-garden-other')).toHaveTextContent('Laptop');
  expect(screen.getByTestId('conversation-north-ideas')).toHaveTextContent('north');
});
