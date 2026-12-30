import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { useRequestToastPreferences as preferences } from '@/features/request-toasts/request-toast-preferences';
import { useSettingsStore } from '@/store/settings';
import { NotificationsPane } from '../NotificationsPane';

const update = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/settings', () => ({ updateGeneralSettings: update, getGeneralSettings: vi.fn() }));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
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

const request = (name: string) => within(screen.getByRole('group', { name }));
const inMainframe = (name: string) => request(name).getByRole('combobox', { name: 'In Mainframe' });
const pushToPhone = (name: string) => request(name).getByRole('switch', { name: 'Banner or push' });

it.each([
  ['Tool request', 'tool', 'toolRequest'],
  ['User question', 'question', 'userQuestion'],
  ['Plan approval', 'plan', 'planApproval'],
])(
  'lists %s once, with a choice for the app and one for the phone that leave each other alone',
  async (name, kind, key) => {
    await reloadPreferences(null);
    update.mockClear();
    render(<NotificationsPane port={43101} />);
    expect(screen.getAllByText(name)).toHaveLength(1);

    fireEvent.click(pushToPhone(name));
    expect(update.mock.calls).toEqual([[43101, { notifications: { permission: { [key]: false } } }]]);
    expect(inMainframe(name)).toHaveTextContent('In the session only');

    fireEvent.keyDown(inMainframe(name), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Also as a toast' }));
    expect(inMainframe(name)).toHaveTextContent('Also as a toast');
    expect(preferences.getState().enabled).toEqual({ [kind]: true });
    expect(pushToPhone(name)).not.toBeChecked();
    expect(update).toHaveBeenCalledOnce();
  },
);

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
  expect(screen.getByRole('switch', { name: 'Task complete' })).toBeChecked();
  expect(update).not.toHaveBeenCalled();
  view.unmount();

  await reloadPreferences(localStorage.getItem('mf:request-toasts'));
  render(<NotificationsPane port={43101} />);
  expect(worktrees()).toHaveAttribute('aria-checked', String(offers));
  expect(delegated()).toHaveAttribute('aria-checked', String(results));
  expect(inMainframe('Tool request')).toHaveTextContent('Also as a toast');
  expect(inMainframe('Plan approval')).toHaveTextContent('In the session only');
});

it('restores a rejected phone choice without undoing a different save', async () => {
  update.mockRejectedValueOnce(new Error('Offline'));
  render(<NotificationsPane port={31534} />);
  const toggle = screen.getByRole('switch', { name: 'Task complete' });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('switch', { name: 'Session error' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not saved, still on. Offline');
  expect(toggle).toBeChecked();
  expect(screen.getByRole('switch', { name: 'Session error' })).not.toBeChecked();
});

it('leaves the new worker’s phone choice alone when the previous worker rejects a save', async () => {
  const previous = getActiveDaemon();
  update.mockRejectedValueOnce(new Error('Offline'));
  const view = render(<NotificationsPane port={31534} />);
  try {
    fireEvent.click(pushToPhone('Tool request'));
    view.unmount();
    setActiveDaemon({ ...previous, id: 'other' });
    useSettingsStore.getState().patchGeneral({ notifications: { permission: { toolRequest: false } } });
    await act(async () => render(<NotificationsPane port={31535} />));
    expect(pushToPhone('Tool request')).not.toBeChecked();
  } finally {
    setActiveDaemon(previous);
  }
});
