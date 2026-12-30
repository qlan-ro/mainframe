import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SessionsScreen from '../../../app/(tabs)/sessions';

const { getProjects, getChats } = vi.hoisted(() => ({
  getProjects: vi.fn(async () => [{ id: 'inventory', name: 'Inventory' }]),
  getChats: vi.fn(async () => []),
}));

vi.mock('../../../lib/api', () => ({ getProjects, getChats }));
vi.mock('../../../lib/shared-bots/directory', () => ({ useSharedDirectory: () => [] }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/archive-session', () => ({ archiveSessionWithConfirm: vi.fn() }));
vi.mock('../../../store/servers', () => ({
  useServersStore: Object.assign((selector: (state: { servers: [] }) => unknown) => selector({ servers: [] }), {
    subscribe: vi.fn(),
  }),
}));
vi.mock('../SessionsHome', () => ({ SessionsHome: () => null }));
vi.mock('../NewSessionSheet', () => ({ NewSessionSheet: () => null }));
vi.mock('../RenameSessionSheet', () => ({ RenameSessionSheet: () => null }));
vi.mock('../../daemon/DaemonSheet', () => ({ DaemonSheet: () => null }));
vi.mock('../../daemon/AddServerSheet', () => ({ AddServerSheet: () => null }));
vi.mock('../../daemon/RenameSheet', () => ({ RenameSheet: () => null }));
vi.mock('../../daemon/RepairSheet', () => ({ RepairSheet: () => null }));
vi.mock('../../daemon/RemoveConfirm', () => ({ confirmRemoveServer: vi.fn() }));

it('leaves the initial projects and chats fetch to app initialization', async () => {
  render(<SessionsScreen />);
  await Promise.resolve();
  expect(getProjects).not.toHaveBeenCalled();
  expect(getChats).not.toHaveBeenCalled();
});
