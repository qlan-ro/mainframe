import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('../daemon-client', () => ({
  daemonClient: {
    disconnect: vi.fn(),
    resetSubscriptions: vi.fn(),
    connectTo: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../api', () => ({
  getProjects: vi.fn().mockResolvedValue([]),
  getChats: vi.fn().mockResolvedValue([]),
  getAdapters: vi.fn().mockResolvedValue([]),
  getProviderSettings: vi.fn().mockResolvedValue({}),
  getProviderCliStatuses: vi.fn().mockResolvedValue([]),
  getProviderQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock('../acp/clients', () => ({ resetAcpClients: vi.fn() }));
vi.mock('../acp/sessions', () => ({ disposeChatSessions: vi.fn() }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => 'uuid') }));

import { switchServer } from '../switch-server';
import { daemonClient } from '../daemon-client';
import { resetAcpClients } from '../acp/clients';
import { disposeChatSessions } from '../acp/sessions';
import { useServersStore } from '../../store/servers';
import { useProjectsStore } from '../../store/projects';
import { useChatsStore } from '../../store/chats';
import { useAdaptersStore } from '../../store/adapters';
import { useQuotaStore } from '../../store/quota';
import { useCliUpdateStore } from '../../store/cli-update';
import type { PendingGate } from '../acp/gate';

const gate: PendingGate = {
  rpcId: 'gate-req_001',
  request: { requestId: 'req_001', toolUseId: 'toolu_01A', toolName: 'Bash', input: {}, suggestions: [] },
  options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
  synthesized: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  useServersStore.setState({
    servers: [{ id: 's2', label: 'Target', host: 'https://t.dev', pairedAt: 0 }],
    activeId: 's1',
    status: {},
  });
  useProjectsStore.setState({ projects: [{ id: 'p1' } as Project], activeProjectId: 'p1' });
  useChatsStore.setState({
    chats: [{ id: 'c1' } as Chat],
    messages: new Map([['c1', []]]),
    pendingPermissions: new Map([['c1', gate]]),
    runStates: new Map([['c1', 'running']]),
    historyLoaded: new Set(['c1']),
    processes: new Map(),
  });
  useAdaptersStore.setState({ adapters: [{ id: 'claude', name: 'Claude', available: true }] });
  useQuotaStore.setState({ byId: { claude: { status: 'ok', modelWindows: [], observedAt: 1 } } });
  useCliUpdateStore.setState({
    byId: {
      claude: {
        adapterId: 'claude',
        updateAvailable: false,
        installMethod: 'npm',
        updateCommand: '',
        canUpdate: true,
        checkFailed: false,
      },
    },
  });
});

describe('switchServer', () => {
  it('activates the target, tears down, clears stores, reconnects, and refetches', async () => {
    await switchServer('s2');

    const servers = useServersStore.getState();
    expect(servers.activeId).toBe('s2');
    expect(servers.status.s2).toBe('connecting');

    expect(daemonClient.disconnect).toHaveBeenCalledTimes(1);
    expect(daemonClient.resetSubscriptions).toHaveBeenCalledTimes(1);
    expect(disposeChatSessions).toHaveBeenCalledTimes(1);
    expect(resetAcpClients).toHaveBeenCalledTimes(1);
    expect(daemonClient.connectTo).toHaveBeenCalledWith({ id: 's2', host: 'https://t.dev' });

    expect(useProjectsStore.getState().projects).toHaveLength(0);
    expect(useProjectsStore.getState().activeProjectId).toBeNull();
    expect(useChatsStore.getState().chats).toHaveLength(0);
    expect(useChatsStore.getState().messages.size).toBe(0);
    expect(useChatsStore.getState().pendingPermissions.size).toBe(0);
    expect(useChatsStore.getState().runStates.size).toBe(0);
    expect(useChatsStore.getState().historyLoaded.size).toBe(0);
    expect(useAdaptersStore.getState().adapters).toHaveLength(0);
    expect(useQuotaStore.getState().byId).toEqual({});
    expect(useCliUpdateStore.getState().byId).toEqual({});
  });

  it('leaves the acp layer and the stores alone for an unknown server id', async () => {
    await switchServer('missing');

    expect(disposeChatSessions).not.toHaveBeenCalled();
    expect(resetAcpClients).not.toHaveBeenCalled();
    expect(useChatsStore.getState().pendingPermissions.get('c1')).toEqual(gate);
  });

  it('is a no-op for an unknown server id', async () => {
    await switchServer('missing');
    expect(daemonClient.connectTo).not.toHaveBeenCalled();
    expect(useServersStore.getState().activeId).toBe('s1');
  });
});
