import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Alert } from 'react-native';

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, Alert: { alert: vi.fn() } };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../../lib/auth', () => ({ clearToken: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../lib/token-store', () => ({ clearToken: vi.fn().mockResolvedValue(undefined) }));

import { useServersStore } from '../../../store/servers';
import { confirmRemoveServer } from '../RemoveConfirm';

const SERVER = { id: 's1', label: 'Studio', host: 'https://studio.mainframe.dev', pairedAt: 0 };

describe('confirmRemoveServer', () => {
  beforeEach(() => {
    useServersStore.setState({ servers: [SERVER], activeId: 's1', status: { s1: 'connected' } });
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const remove = buttons?.find((b) => b.text === 'Remove');
      remove?.onPress?.();
    });
  });

  it('shows a native alert naming the server and removes it on confirm', () => {
    const onRemoved = vi.fn();
    confirmRemoveServer(SERVER, onRemoved);

    expect(Alert.alert).toHaveBeenCalledWith(
      'Remove Studio?',
      expect.stringContaining('erases its token from the keychain'),
      expect.any(Array),
    );
    expect(useServersStore.getState().servers).toHaveLength(0);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it('does not remove the server when Cancel is pressed', () => {
    vi.spyOn(Alert, 'alert').mockImplementation(() => {
      /* simulate Cancel: no button pressed */
    });
    confirmRemoveServer(SERVER);
    expect(useServersStore.getState().servers).toHaveLength(1);
  });
});
