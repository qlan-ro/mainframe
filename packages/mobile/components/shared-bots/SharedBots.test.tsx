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
  await openRow(/Garden, Fix the pump, Olivia handed you this chat/);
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
