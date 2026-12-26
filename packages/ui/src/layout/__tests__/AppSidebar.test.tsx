/** The sidebar is the only frame around every view, so each one has to lead back and keep Settings and the account in reach. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { SidebarProvider } from '@/components/ui/sidebar';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs, type SidebarView } from '@/store/ui-prefs';

const { list, broken } = vi.hoisted(() => {
  const broken = new Set<string>();
  const list = (name: string) => () => {
    if (broken.has(name)) throw new Error('odd row');
    return <p>{name}</p>;
  };
  return { list, broken };
});
vi.mock('@/features/sessions/SessionSidebar', () => ({ SessionSidebar: list('chats list') }));
vi.mock('@/features/tasks/sidebar-list/TasksSidebarList', () => ({ TasksSidebarList: list('tasks list') }));
vi.mock('@/features/automations/sidebar-list/AutomationsSidebarList', () => ({
  AutomationsSidebarList: list('automations list'),
}));
vi.mock('@/features/setup-advisor/AdvisorSidebarList', () => ({ AdvisorSidebarList: list('advisor list') }));
vi.mock('@/features/quota/UsagePill', () => ({ UsagePill: () => null }));

import { AppSidebar } from '../AppSidebar';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

const show = (view: SidebarView) => {
  useUiPrefs.setState({ sidebarView: view, sidebarVisible: true });
  return render(
    <ActiveDaemonProvider>
      <ConnectionStatusProvider value={{ state: 'connected', daemonStatus: 'ok' }}>
        <DaemonPortProvider port={49012}>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </DaemonPortProvider>
      </ConnectionStatusProvider>
    </ActiveDaemonProvider>,
  );
};
const view = () => {
  const { sidebarView } = useUiPrefs.getState();
  return [sidebarView, useSettingsStore.getState().activeTab];
};

beforeEach(() => useSettingsStore.setState({ activeTab: 'general' }));
afterEach(() => {
  broken.clear();
  vi.restoreAllMocks();
  useCloudAccount.setState({ account: null });
});

it.each<[SidebarView, string]>([
  ['tasks', 'tasks list'],
  ['automations', 'automations list'],
  ['advisor', 'advisor list'],
  ['settings', 'Account and workers'],
])('leads from %s back to the projects', async (from, shows) => {
  show(from);
  expect(await screen.findByText(shows)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
  expect(await screen.findByText('chats list')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'All projects' })).toBeNull();
});

it('keeps the way back and Settings in reach when a list breaks', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  broken.add('tasks list');
  show('tasks');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t show the sidebar');
  expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
  expect(await screen.findByText('chats list')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps Settings and the account apart in the footer', () => {
  show('chats');
  const settings = screen.getByRole('button', { name: 'Settings' });
  const account = screen.getByTestId('sidebar-account');
  fireEvent.click(account);
  fireEvent.click(screen.getByTestId('account-settings'));
  expect(view()).toEqual(['settings', 'account']);
  expect([settings, account].map((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([false, true]);
  fireEvent.click(settings);
  expect(view()).toEqual(['settings', 'general']);
  expect([settings, account].map((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([true, false]);
});

it('names who is signed in on the avatar, with their initial', () => {
  show('chats');
  expect(screen.getByRole('button', { name: /^Account and workers · Signed out/ })).toBeInTheDocument();
  expect(screen.queryByTestId('sidebar-account-initial')).toBeNull();
  const profile = { id: 'u1', name: 'sam' };
  act(() => useCloudAccount.setState({ account: { profile } as Account }));
  expect(screen.getByRole('button', { name: /^Account and workers · sam/ })).toHaveTextContent('S');
});
