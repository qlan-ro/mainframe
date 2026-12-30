import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ permission: 'undetermined', ask: vi.fn() }));
vi.mock('../../lib/push-registration', () => ({
  pushPermission: async () => phone.permission,
  askForPush: phone.ask,
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

import { useSettingsStore } from '../../store/settings';
import { NotifyCard } from './NotifyCard';

const question = 'Should this phone tell you when the agent is done or needs you?';

beforeEach(() => {
  phone.permission = 'undetermined';
  phone.ask.mockReset().mockResolvedValue('granted');
  useSettingsStore.setState({ notifyLater: false });
});

it('asks once an agent works, stays when it is done, and leaves the system question to the button', async () => {
  const { rerender } = render(<NotifyCard working={false} />);
  await waitFor(() => expect(screen.queryByText(question)).toBeNull());
  rerender(<NotifyCard working />);
  expect(await screen.findByText(question)).toBeVisible();
  rerender(<NotifyCard working={false} />);
  expect(phone.ask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Turn on notifications'));
  await waitFor(() => expect(screen.queryByText(question)).toBeNull());
  expect(phone.ask).toHaveBeenCalledTimes(1);
});

it('does not ask again after Not now', async () => {
  const { unmount } = render(<NotifyCard working />);
  fireEvent.click(await screen.findByText('Not now'));
  expect(screen.queryByText(question)).toBeNull();
  unmount();
  render(<NotifyCard working />);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(screen.queryByText(question)).toBeNull();
  expect(phone.ask).not.toHaveBeenCalled();
});
