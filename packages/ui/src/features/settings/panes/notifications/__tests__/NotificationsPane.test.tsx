import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { useRequestToastPreferences as preferences } from '@/features/request-toasts/request-toast-preferences';
import { useSettingsStore } from '@/store/settings';
import { NotificationsPane } from '../NotificationsPane';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings: update, getGeneralSettings: vi.fn() }));

beforeEach(() => useSettingsStore.getState().loadGeneral(structuredClone(GENERAL_DEFAULTS)));

it('saves only the notification that changed, whatever else was toggled just before', () => {
  render(<NotificationsPane port={31415} />);
  expect(screen.queryByRole('heading', { name: 'Notifications' })).toBeNull();
  for (const toggle of ['task-complete', 'session-error', 'attention-request', 'plugin']) {
    const control = screen.getByTestId(`settings-notify-${toggle}-toggle`);
    expect(control).toBeChecked();
    fireEvent.click(control);
    expect(control).not.toBeChecked();
  }
  // The daemon merges each patch into what it has stored.
  expect(update.mock.calls).toEqual([
    [31415, { notifications: { chat: { taskComplete: false } } }],
    [31415, { notifications: { chat: { sessionError: false } } }],
    [31415, { notifications: { chat: { attentionRequest: false } } }],
    [31415, { notifications: { other: { plugin: false } } }],
  ]);
  expect(useSettingsStore.getState().general.notifications).toEqual({
    chat: { taskComplete: false, sessionError: false, attentionRequest: false },
    permission: GENERAL_DEFAULTS.notifications.permission,
    other: { plugin: false },
  });
});

function reloadPreferences(saved: string | null) {
  preferences.setState(preferences.getInitialState());
  if (saved === null) localStorage.removeItem('mf:request-toasts');
  else localStorage.setItem('mf:request-toasts', saved);
  return preferences.persist.rehydrate();
}

it('enables offer and result toasts on a fresh profile', async () => {
  await reloadPreferences(null);
  render(<NotificationsPane port={43101} />);
  expect(screen.getByRole('switch', { name: 'Worktree offers' })).toBeChecked();
  expect(screen.getByRole('switch', { name: 'Delegated chat results' })).toBeChecked();
});

it.each([
  { offers: true, results: true },
  { offers: false, results: true },
  { offers: true, results: false },
  { offers: false, results: false },
])('restores offers=$offers and results=$results alongside saved permission choices', async ({ offers, results }) => {
  update.mockClear();
  const legacy = JSON.stringify({ state: { enabled: { tool: true, plan: false } }, version: 0 });
  await reloadPreferences(legacy);
  const view = render(<NotificationsPane port={43101} />);
  const worktrees = () => screen.getByRole('switch', { name: 'Worktree offers' });
  const delegated = () => screen.getByRole('switch', { name: 'Delegated chat results' });
  expect(worktrees()).toBeChecked();
  expect(delegated()).toBeChecked();
  fireEvent.click(worktrees());
  expect(worktrees()).not.toBeChecked();
  expect(delegated()).toBeChecked();
  if (offers) fireEvent.click(worktrees());
  if (!results) fireEvent.click(delegated());
  expect(screen.getByRole('switch', { name: 'Task Complete' })).toBeChecked();
  expect(update).not.toHaveBeenCalled();
  view.unmount();

  await reloadPreferences(localStorage.getItem('mf:request-toasts'));
  render(<NotificationsPane port={43101} />);
  expect(worktrees()).toHaveAttribute('aria-checked', String(offers));
  expect(delegated()).toHaveAttribute('aria-checked', String(results));
  expect(screen.getByRole('combobox', { name: 'Tool Request' })).toHaveValue('toast');
  expect(screen.getByRole('combobox', { name: 'Plan Approval' })).toHaveValue('session');
});
