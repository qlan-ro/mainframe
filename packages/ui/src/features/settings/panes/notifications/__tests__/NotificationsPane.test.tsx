import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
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
