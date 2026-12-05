import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getToken, setToken, useTokenRevisions } from '../../../lib/token-store';
import { useTranscriptBridge } from './useTranscriptBridge';

vi.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => {
      values.set(key, value);
    },
  };
});

vi.mock('../../../lib/auth', () => ({
  getActiveBaseUrl: async () => 'https://daemon.example',
  getActiveToken: async () => (await getToken('paired-daemon')) ?? 'fixture-token',
}));

it('keeps the transcript after a command times out and opens another chat in the same page', async () => {
  vi.useFakeTimers();
  try {
    const { result, rerender, unmount } = renderHook(
      ({ chatId }) => useTranscriptBridge('http://127.0.0.1:39827/transcript.html', chatId, 'dark', 1, 'generation'),
      { initialProps: { chatId: 'first' } },
    );
    const injectJavaScript = vi.fn();
    result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
    const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
    await act(async () => emit({ type: 'ready' }));
    expect(injectJavaScript.mock.calls[0][0]).toContain('"type":"init"');
    await act(async () => {
      emit({ type: 'chat-state', chatId: 'first', load: 'ready', runState: 'idle', canSend: true, queuedCount: 0 });
      emit({ type: 'result', requestId: '1', ok: true });
    });

    const delivery = result.current.chatRequest('first', { type: 'send', text: 'Add a lantern path.' });
    await act(async () => vi.advanceTimersByTimeAsync(34_999));
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(await delivery).toBe(false);
    expect(result.current.failed).toBe(false);
    expect(result.current.state.canSend).toBe(true);

    await act(async () => rerender({ chatId: 'second' }));
    expect(injectJavaScript.mock.calls[2][0]).toContain('"type":"open-chat","chatId":"second"');
    await act(async () => emit({ type: 'result', requestId: '3', ok: true }));
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('initializes the same chat with the replacement token and sends through the new page', async () => {
  await setToken('paired-daemon', 'old-fixture-token');
  const { result } = renderHook(() => {
    const revision = useTokenRevisions((s) => s['paired-daemon'] ?? 0);
    return useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'dark', 1, String(revision));
  });
  const injectJavaScript = vi.fn();
  result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
  const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
  await act(async () => emit({ type: 'ready' }));
  expect(injectJavaScript.mock.calls[0][0]).toContain('"token":"old-fixture-token"');
  await act(async () => {
    emit({ type: 'chat-state', chatId: 'first', load: 'ready', runState: 'idle', canSend: true, queuedCount: 0 });
    emit({ type: 'result', requestId: '1', ok: true });
  });

  await act(async () => setToken('different-daemon', 'unrelated-fixture-token'));
  expect(injectJavaScript).toHaveBeenCalledTimes(1);

  await act(async () => setToken('paired-daemon', 'replacement-fixture-token'));
  expect(result.current.state.canSend).toBe(false);
  await act(async () => emit({ type: 'ready' }));
  expect(injectJavaScript.mock.calls[1][0]).toContain('"type":"init"');
  expect(injectJavaScript.mock.calls[1][0]).toContain('"token":"replacement-fixture-token"');
  await act(async () => emit({ type: 'result', requestId: '2', ok: true }));

  const delivery = result.current.chatRequest('first', { type: 'send', text: 'Add a lantern path.' });
  expect(injectJavaScript.mock.calls[2][0]).toContain('"type":"send"');
  await act(async () => emit({ type: 'result', requestId: '3', ok: true }));
  expect(await delivery).toBe(true);
});
