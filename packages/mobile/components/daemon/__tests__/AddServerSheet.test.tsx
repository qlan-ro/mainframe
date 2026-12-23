import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { ChevronLeft: Icon, Server: Icon, Shield: Icon };
});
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
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn().mockResolvedValue(undefined),
  deleteItemAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../lib/switch-server', () => ({ switchServer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../lib/auth', () => ({ setToken: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../lib/device-id', () => ({ getDeviceUuid: vi.fn().mockResolvedValue('device-1') }));
type SheetProps = { visible: boolean; onClose: () => void; children?: React.ReactNode; testID?: string };
/** `close` is what a swipe calls. */
const sheet = vi.hoisted(() => ({ close: () => {} }));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, onClose, children, testID }: SheetProps) => {
    sheet.close = onClose;
    return visible ? React.createElement('div', { 'data-testid': testID }, children) : null;
  },
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

import { useServersStore } from '../../../store/servers';
import { switchServer } from '../../../lib/switch-server';
import { setToken } from '../../../lib/auth';
import { AddServerSheet } from '../AddServerSheet';

describe('AddServerSheet', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    useServersStore.setState({ servers: [], activeId: null, status: {} });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('advances to the code step once the URL verifies', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true });
    const { getByTestId, queryByTestId } = render(<AddServerSheet visible onClose={vi.fn()} />);

    fireEvent.change(getByTestId('add-server-sheet-url-input'), {
      target: { value: 'https://studio.mainframe.dev' },
    });
    fireEvent.click(getByTestId('add-server-sheet-verify'));

    await waitFor(() => expect(queryByTestId('add-server-sheet-back')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('https://studio.mainframe.dev/health');
  });

  it('shows an error when the URL is not reachable', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false });
    const { getByTestId } = render(<AddServerSheet visible onClose={vi.fn()} />);

    fireEvent.change(getByTestId('add-server-sheet-url-input'), { target: { value: 'https://dead.example.com' } });
    fireEvent.click(getByTestId('add-server-sheet-verify'));

    await waitFor(() => expect(getByTestId('add-server-sheet-error')).toBeTruthy());
  });

  it('says what to check when the address leads nowhere, not what the system said', async () => {
    fetchMock.mockRejectedValueOnce(
      new Error('fetch failed: A server with the specified hostname could not be found.'),
    );
    const { getByTestId } = render(<AddServerSheet visible onClose={vi.fn()} />);
    fireEvent.change(getByTestId('add-server-sheet-url-input'), { target: { value: 'http:/' } });
    fireEvent.click(getByTestId('add-server-sheet-verify'));
    await waitFor(() =>
      expect(getByTestId('add-server-sheet-error').textContent).toBe(
        'Couldn’t reach this worker. Check the address, and that remote access is on.',
      ),
    );
  });

  it('registers the server and switches to it once pairing succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ success: true, data: { token: 'tok-123' } }) });
    const onClose = vi.fn();
    const { getByTestId } = render(<AddServerSheet visible onClose={onClose} />);

    fireEvent.change(getByTestId('add-server-sheet-url-input'), {
      target: { value: 'https://studio.mainframe.dev' },
    });
    fireEvent.click(getByTestId('add-server-sheet-verify'));
    await waitFor(() => expect(getByTestId('add-server-sheet-pair')).toBeTruthy());

    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'ABC123' } });
    fireEvent.click(getByTestId('add-server-sheet-pair'));

    await waitFor(() => expect(switchServer).toHaveBeenCalled());
    expect(setToken).toHaveBeenCalledWith(expect.any(String), 'tok-123');
    expect(useServersStore.getState().servers).toHaveLength(1);
    expect(useServersStore.getState().servers[0].host).toBe('https://studio.mainframe.dev');
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps the address, and nothing of the code step, when the sheet closes by a swipe', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true });
    const { getByTestId } = render(<AddServerSheet visible onClose={vi.fn()} />);
    const url = 'https://studio.mainframe.dev';
    fireEvent.change(getByTestId('add-server-sheet-url-input'), { target: { value: url } });
    fireEvent.click(getByTestId('add-server-sheet-verify'));
    await waitFor(() => expect(getByTestId('add-server-sheet-pair')).toBeTruthy());
    fireEvent.change(getByTestId('pair-code-input-hidden'), { target: { value: 'ABC' } });

    act(() => sheet.close());
    expect((getByTestId('add-server-sheet-url-input') as HTMLInputElement).value).toBe(url);
    fetchMock.mockResolvedValueOnce({ ok: true });
    fireEvent.click(getByTestId('add-server-sheet-verify'));
    await waitFor(() => expect((getByTestId('pair-code-input-hidden') as HTMLInputElement).value).toBe(''));
  });
});
