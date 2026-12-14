import { router } from 'expo-router';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getToken, setToken, useTokenRevisions } from '../../../lib/token-store';
import { useSessionCommandsStore } from '../../../store/session-commands';
import { useSessionConfigStore } from '../../../store/session-config';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { useTranscriptBridge } from './useTranscriptBridge';

vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));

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

it('replays the same send after an ACK timeout and accepts a late result', async () => {
  vi.useFakeTimers();
  try {
    const { result, rerender, unmount } = renderHook(
      ({ chatId }) =>
        useTranscriptBridge('http://127.0.0.1:39827/transcript.html', chatId, 'dark', 1, false, 'generation'),
      { initialProps: { chatId: 'first' } },
    );
    const injectJavaScript = vi.fn();
    result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
    const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
    await act(async () => emit({ type: 'ready' }));
    expect(injectJavaScript.mock.calls[0][0]).toContain('"type":"init"');
    await act(async () => {
      emit({
        type: 'chat-state',
        chatId: 'first',
        load: 'ready',
        runState: 'idle',
        canSend: true,
        hasMessages: false,
        queuedCount: 0,
      });
      emit({ type: 'result', requestId: '1', ok: true });
    });

    const delivery = result.current.chatRequest('first', { type: 'send', text: 'Add a lantern path.' });
    await act(async () => vi.advanceTimersByTimeAsync(34_999));
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(injectJavaScript.mock.calls[2]).toEqual(injectJavaScript.mock.calls[1]);
    await act(async () => emit({ type: 'result', requestId: '2', ok: true }));
    expect(await delivery).toBe(true);
    expect(result.current.failure).toBeNull();
    expect(result.current.state.canSend).toBe(true);
    await act(async () =>
      emit({
        type: 'chat-state',
        chatId: 'stale',
        load: 'ready',
        runState: 'idle',
        canSend: false,
        hasMessages: false,
        queuedCount: 0,
      }),
    );
    expect(result.current.state.chatId).toBe('first');
    const edit = result.current.chatRequest('first', {
      type: 'edit-queued',
      chatId: 'first',
      messageId: 'q1',
      text: 'Keep my edit',
    });
    const conflict = expect(edit).rejects.toMatchObject({ status: 409, code: 'queued_message_gone' });
    await act(async () => emit({ type: 'result', requestId: '3', ok: false, code: 'queued_message_gone' }));
    await conflict;

    await act(async () => rerender({ chatId: 'second' }));
    expect(injectJavaScript.mock.calls[4][0]).toContain('"type":"open-chat","chatId":"second"');
    await act(async () => emit({ type: 'result', requestId: '4', ok: true }));
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('initializes the same chat with the replacement token and sends through the new page', async () => {
  await setToken('paired-daemon', 'old-fixture-token');
  const { result } = renderHook(() => {
    const revision = useTokenRevisions((s) => s['paired-daemon'] ?? 0);
    return useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'dark', 1, false, String(revision));
  });
  const injectJavaScript = vi.fn();
  result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
  const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
  await act(async () => emit({ type: 'ready' }));
  expect(injectJavaScript.mock.calls[0][0]).toContain('"token":"old-fixture-token"');
  await act(async () => {
    emit({
      type: 'chat-state',
      chatId: 'first',
      load: 'ready',
      runState: 'idle',
      canSend: true,
      hasMessages: false,
      queuedCount: 0,
    });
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

it.each([
  { code: 'send_failed', handled: true },
  { code: undefined, handled: false },
])('settles a native send with handled=$handled for $code', async ({ code, handled }) => {
  const { result } = renderHook(() =>
    useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'light', 1, false, 'page'),
  );
  const injectJavaScript = vi.fn();
  result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
  const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
  await act(async () => emit({ type: 'ready' }));
  await act(async () => emit({ type: 'result', requestId: '1', ok: true }));

  const delivery = result.current.chatRequest('first', { type: 'send', text: 'Check the rain plan' });
  expect(injectJavaScript.mock.lastCall?.[0]).toContain('"type":"send"');
  await act(async () => emit({ type: 'result', requestId: '2', ok: false, code }));
  expect(await delivery).toBe(handled);
});

it('gives up on a send the page reloaded under as unconfirmed, and never writes it again', async () => {
  vi.useFakeTimers();
  try {
    const { result, rerender } = renderHook(
      ({ generation }) =>
        useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'light', 1, false, generation),
      { initialProps: { generation: 'page' } },
    );
    const injectJavaScript = vi.fn();
    result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
    const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
    await act(async () => emit({ type: 'ready' }));
    await act(async () => emit({ type: 'result', requestId: '1', ok: true }));
    const sends = () => injectJavaScript.mock.calls.filter(([script]) => String(script).includes('"type":"send"'));

    const delivery = result.current.chatRequest('first', { type: 'send', text: 'Check the rain plan' });
    const unconfirmed = expect(delivery).rejects.toBeInstanceOf(UnconfirmedSend);
    await act(async () => rerender({ generation: 'reloaded' }));
    await unconfirmed;
    await act(async () => vi.advanceTimersByTimeAsync(70_000));

    expect(sends()).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('reports when the transcript page does not start and clears the reason on retry', async () => {
  vi.useFakeTimers();
  try {
    const { result, rerender, unmount } = renderHook(
      ({ generation }) =>
        useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'light', 1, false, generation),
      { initialProps: { generation: 'first-attempt' } },
    );
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(result.current).toMatchObject({ failure: 'startup-timeout' });
    rerender({ generation: 'retry' });
    expect(result.current).toMatchObject({ failure: null });
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('starts initialization when the page becomes ready after the startup timeout', async () => {
  vi.useFakeTimers();
  try {
    const { result } = renderHook(() =>
      useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'light', 1, false, 'page'),
    );
    const injectJavaScript = vi.fn();
    result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(result.current.failure).toBe('startup-timeout');
    await act(async () => result.current.receive(JSON.stringify({ version: 1, type: 'ready' })));
    expect(result.current.failure).toBeNull();
    expect(injectJavaScript.mock.calls[0][0]).toContain('"type":"init"');
  } finally {
    vi.useRealTimers();
  }
});

it('reports when the ready page has no WebView to receive init', async () => {
  const { result } = renderHook(() =>
    useTranscriptBridge('http://127.0.0.1:39827/transcript.html', 'first', 'light', 1, false, 'page'),
  );
  expect(result.current.web.current).toBeNull();
  await act(async () => result.current.receive(JSON.stringify({ version: 1, type: 'ready' })));
  expect(result.current.failure).toBe('init-unavailable');
});

it.each([
  { command: 'init', reply: false, expected: 'init-rejected' },
  { command: 'init', reply: undefined, expected: 'init-timeout' },
  { command: 'open-chat', reply: false, expected: 'open-chat' },
  { command: 'open-chat', reply: undefined, expected: 'open-chat' },
])('reports $expected for $command with reply $reply', async ({ command, reply, expected }) => {
  vi.useFakeTimers();
  try {
    const { result, rerender } = renderHook(
      ({ chatId }) => useTranscriptBridge('http://127.0.0.1:39827/transcript.html', chatId, 'light', 1, false, 'page'),
      { initialProps: { chatId: 'first' } },
    );
    const injectJavaScript = vi.fn();
    result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
    const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
    await act(async () => emit({ type: 'ready' }));
    let requestId = '1';
    if (command === 'open-chat') {
      await act(async () => emit({ type: 'result', requestId, ok: true }));
      await act(async () => rerender({ chatId: 'second' }));
      requestId = '2';
    }
    expect(injectJavaScript.mock.lastCall?.[0]).toContain(`"type":"${command}"`);
    if (reply === undefined) {
      await act(async () => vi.advanceTimersByTimeAsync(35000));
    } else {
      await act(async () => emit({ type: 'result', requestId, ok: reply }));
    }
    expect(result.current.failure).toBe(expected);
  } finally {
    vi.useRealTimers();
  }
});

it('pushes only a distinct destination from the acknowledged active chat', async () => {
  vi.mocked(router.push).mockClear();
  const { result, rerender } = renderHook(
    ({ chatId }) => useTranscriptBridge('http://127.0.0.1:39827/transcript.html', chatId, 'light', 1, false, 'page'),
    { initialProps: { chatId: 'first' } },
  );
  result.current.web.current = { injectJavaScript: vi.fn() } as unknown as NonNullable<
    typeof result.current.web.current
  >;
  const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
  const open = (chatId: string, targetChatId: string, kind = 'task') =>
    emit({ type: 'open-session', chatId, targetChatId, kind });
  await act(async () => emit({ type: 'ready' }));
  open('first', 'child');
  expect(router.push).not.toHaveBeenCalled();
  await act(async () => emit({ type: 'result', requestId: '1', ok: true }));
  open('wrong-source', 'child');
  open('first', 'first');
  expect(router.push).not.toHaveBeenCalled();
  open('first', 'child');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[chatId]', params: { chatId: 'child', kind: 'task' } });
  vi.mocked(router.push).mockClear();
  await act(async () => rerender({ chatId: 'second' }));
  open('first', 'child');
  open('second', 'child');
  expect(router.push).not.toHaveBeenCalled();
  await act(async () => emit({ type: 'result', requestId: '2', ok: true }));
  open('second', 'forked', 'fork');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[chatId]', params: { chatId: 'forked', kind: 'fork' } });
});

it('keeps the parked chat current, so reopening it shows what another device changed meanwhile', async () => {
  const { result, rerender } = renderHook(
    ({ chatId }: { chatId?: string }) =>
      useTranscriptBridge('http://127.0.0.1:39827/transcript.html', chatId, 'light', 1, false, 'page'),
    { initialProps: { chatId: 'first' } as { chatId?: string } },
  );
  const injectJavaScript = vi.fn();
  result.current.web.current = { injectJavaScript } as unknown as NonNullable<typeof result.current.web.current>;
  const emit = (event: object) => result.current.receive(JSON.stringify({ version: 1, ...event }));
  const chatState = (queueRows: object[]) => ({
    type: 'chat-state',
    chatId: 'first',
    load: 'ready',
    runState: 'running',
    canSend: true,
    hasMessages: true,
    queuedCount: queueRows.length,
    queueRows,
  });
  const model = (currentValue: string) => [
    {
      type: 'select',
      configId: 'model',
      name: 'Model',
      currentValue,
      options: [{ value: currentValue, name: currentValue }],
    },
  ];
  await act(async () => emit({ type: 'ready' }));
  await act(async () => {
    emit(chatState([{ messageId: 'q1', content: 'Then the docs' }]));
    emit({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: model('sonnet') });
    emit({ type: 'result', requestId: '1', ok: true });
  });

  await act(async () => rerender({ chatId: undefined }));
  await act(async () => {
    emit(chatState([]));
    emit({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: model('opus') });
    emit({ type: 'commands', chatId: 'first', commands: [{ name: 'review', description: 'Review' }] });
    emit({ ...chatState([]), chatId: 'elsewhere' });
  });
  await act(async () => rerender({ chatId: 'first' }));

  expect(result.current.state).toMatchObject({ chatId: 'first', queuedCount: 0, queueRows: [] });
  expect(useSessionConfigStore.getState()).toMatchObject({ chatId: 'first', options: model('opus') });
  expect(useSessionCommandsStore.getState()).toMatchObject({ chatId: 'first', commands: [{ name: 'review' }] });
  expect(injectJavaScript).toHaveBeenCalledOnce();
});
