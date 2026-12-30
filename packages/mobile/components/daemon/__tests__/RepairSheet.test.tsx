import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

const switchWorker = vi.hoisted(() => vi.fn(async (_id: string) => {}));
vi.mock('../../../lib/switch-server', () => ({ switchServer: switchWorker }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { TriangleAlert: Icon, Check: Icon, Lock: Icon, X: Icon };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue('device-uuid'),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({
    testID,
    style,
    children,
  }: {
    testID?: string;
    style?: unknown;
    children?: React.ReactNode;
  }) => {
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    return React.createElement('div', { 'data-testid': testID, style: flat }, children);
  };
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

const { connectTo } = vi.hoisted(() => ({ connectTo: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: { connectTo } }));

import * as SecureStore from 'expo-secure-store';
import { useServersStore } from '../../../store/servers';
import { composerDraftKey, updateDraft, useComposerDrafts, sendAs, earlierSends } from '../../../store/composer-drafts';
import { useSessionScope } from '../../../store/session-scope';
import { RepairSheet } from '../RepairSheet';

const SERVER = { id: 's1', label: 'Studio', host: 'https://studio.mainframe.dev', pairedAt: 0 };

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

describe('RepairSheet', () => {
  beforeEach(() => {
    useServersStore.setState({ servers: [SERVER], activeId: 's1', status: { s1: 'needs-repair' } });
    fetchMock.mockReset();
    connectTo.mockClear();
  });

  it('renders the address for the target server', () => {
    const { getByTestId } = render(<RepairSheet visible server={SERVER} onClose={vi.fn()} />);
    expect(getByTestId('repair-address')).toHaveValue(SERVER.host);
    expect(getByTestId('repair-sheet-title').textContent).toBe('Pair Studio again');
    expect(getByTestId('repair-sheet-submit').textContent).toBe('Pair again');
  });

  it('re-pairs against the target host, stores the new token, and reconnects the active server', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { token: 'tok-123' } }) });
    const onClose = vi.fn();
    const { getByTestId } = render(<RepairSheet visible server={SERVER} onClose={onClose} />);

    const hidden = getByTestId('pair-code-input-hidden');
    fireEvent.change(hidden, { target: { value: 'ABC123' } });

    expect(getByTestId('repair-sheet-spin')).toBeTruthy();
    expect(getByTestId('repair-sheet-submit')).toHaveTextContent('Pair again');
    await waitFor(() => expect(getByTestId('repair-sheet-submit')).toHaveTextContent('Paired'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://studio.mainframe.dev/api/auth/confirm',
      expect.objectContaining({ method: 'POST' }),
    );

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('daemon_token_s1', 'tok-123');
    expect(useServersStore.getState().status.s1).toBe('connected');
    expect(connectTo).toHaveBeenCalledWith({ id: 's1', host: 'https://studio.mainframe.dev' });
  });

  it('keeps the previous pairing until a fresh code works at the new address', async () => {
    const key = composerDraftKey('s1', 'chat');
    updateDraft(key, () => ({ text: 'Keep me', images: [] }));
    const sent = sendAs(key, 'Keep me', 'chat');
    useSessionScope.getState().setScope('s1', ['project']);
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: 'Invalid code' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { token: 'new-token' } }) });
    const { getByTestId, findByText } = render(<RepairSheet visible server={SERVER} onClose={vi.fn()} />);
    fireEvent.change(getByTestId('repair-address'), { target: { value: 'https://new.example/' } });
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'BAD123' } });
    await findByText(/This code didn’t work/);
    expect(useServersStore.getState().servers).toEqual([SERVER]);
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'NEW123' } });
    await waitFor(() => expect(useServersStore.getState().activeId).toBe('uuid'));
    expect(useServersStore.getState().servers).toEqual([
      expect.objectContaining({ label: 'Studio', host: 'https://new.example', id: 'uuid' }),
    ]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('https://new.example/api/auth/confirm'));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('daemon_token_uuid', 'new-token');
    const next = composerDraftKey('uuid', 'chat');
    expect(useComposerDrafts.getState().drafts[next]?.text).toBe('Keep me');
    expect(earlierSends(next)).toContainEqual({ id: sent.key, key: sent.key, returned: true });
    expect(useSessionScope.getState().scopes.uuid).toEqual(['project']);
    expect(switchWorker).toHaveBeenCalledWith('uuid');
  });

  it('shows an error and keeps the sheet open when the server rejects the code', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: 'Invalid code' }) });
    const onClose = vi.fn();
    const { getByTestId } = render(<RepairSheet visible server={SERVER} onClose={onClose} />);

    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'ABC123' } });

    await waitFor(() =>
      expect(getByTestId('repair-sheet-error').textContent).toBe(
        'This code didn’t work. Check it, or generate a new one.',
      ),
    );
    expect(getByTestId('repair-sheet-submit')).toHaveTextContent('Try again');
    expect(onClose).not.toHaveBeenCalled();
  });
});
