import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getToken, setToken, useTokenRevisions } from '../../../lib/token-store';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { useTranscriptBridge } from './useTranscriptBridge';
import { attachPage, chatState, DOCUMENT, renderTranscriptPage } from './transcript-page.test-utils';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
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
  getActiveDaemonTarget: async () => ({
    baseUrl: 'https://daemon.example',
    token: (await getToken('paired-daemon')) ?? 'fixture-token',
  }),
}));

it('replays the same send after an ACK timeout and accepts a late result', async () => {
  vi.useFakeTimers();
  try {
    const page = renderTranscriptPage({ generation: 'generation', display: { theme: 'dark' } });
    await page.emit({ type: 'ready' });
    expect(page.scripts()[0]).toContain('"type":"init"');
    await act(async () => {
      page.receive(chatState());
      page.receive({ type: 'result', requestId: '1', ok: true });
    });

    const delivery = page.result.current.chatRequest('first', { type: 'send', text: 'Add a lantern path.' });
    await act(async () => vi.advanceTimersByTimeAsync(34_999));
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(page.scripts()[2]).toEqual(page.scripts()[1]);
    await page.emit({ type: 'result', requestId: '2', ok: true });
    expect(await delivery).toBe(true);
    expect(page.result.current.failure).toBeNull();
    expect(page.result.current.state.canSend).toBe(true);
    await page.emit(chatState({ chatId: 'stale', canSend: false }));
    expect(page.result.current.state.chatId).toBe('first');
    const edit = page.result.current.chatRequest('first', {
      type: 'edit-queued',
      chatId: 'first',
      messageId: 'q1',
      text: 'Keep my edit',
    });
    const conflict = expect(edit).rejects.toMatchObject({ status: 409, code: 'queued_message_gone' });
    await page.emit({ type: 'result', requestId: '3', ok: false, code: 'queued_message_gone' });
    await conflict;

    await page.change({ chatId: 'second' });
    expect(page.scripts()[4]).toContain('"type":"open-chat","chatId":"second"');
    await page.emit({ type: 'result', requestId: '4', ok: true });
    page.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('initializes the same chat with the replacement token and sends through the new page', async () => {
  await setToken('paired-daemon', 'old-fixture-token');
  const hook = renderHook(() => {
    const revision = useTokenRevisions((s) => s['paired-daemon'] ?? 0);
    return useTranscriptBridge(
      DOCUMENT,
      'first',
      { theme: 'dark', fontScale: 1, showRunningSteps: false, showMentionedFiles: false },
      String(revision),
    );
  });
  const page = attachPage(hook);
  await page.emit({ type: 'ready' });
  expect(page.scripts()[0]).toContain('"token":"old-fixture-token"');
  await act(async () => {
    page.receive(chatState());
    page.receive({ type: 'result', requestId: '1', ok: true });
  });

  await act(async () => setToken('different-daemon', 'unrelated-fixture-token'));
  expect(page.injectJavaScript).toHaveBeenCalledTimes(1);

  await act(async () => setToken('paired-daemon', 'replacement-fixture-token'));
  expect(hook.result.current.state.canSend).toBe(false);
  await page.emit({ type: 'ready' });
  expect(page.scripts()[1]).toContain('"type":"init"');
  expect(page.scripts()[1]).toContain('"token":"replacement-fixture-token"');
  await page.emit({ type: 'result', requestId: '2', ok: true });

  const delivery = hook.result.current.chatRequest('first', { type: 'send', text: 'Add a lantern path.' });
  expect(page.scripts()[2]).toContain('"type":"send"');
  await page.emit({ type: 'result', requestId: '3', ok: true });
  expect(await delivery).toBe(true);
});

it.each([
  { code: 'send_failed', handled: true },
  { code: undefined, handled: false },
])('settles a native send with handled=$handled for $code', async ({ code, handled }) => {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.emit({ type: 'result', requestId: '1', ok: true });

  const delivery = page.result.current.chatRequest('first', { type: 'send', text: 'Check the rain plan' });
  expect(page.scripts().at(-1)).toContain('"type":"send"');
  await page.emit({ type: 'result', requestId: '2', ok: false, code });
  expect(await delivery).toBe(handled);
});

it('gives up on a send the page reloaded under as unconfirmed, and never writes it again', async () => {
  vi.useFakeTimers();
  try {
    const page = renderTranscriptPage();
    await page.emit({ type: 'ready' });
    await page.emit({ type: 'result', requestId: '1', ok: true });

    const delivery = page.result.current.chatRequest('first', { type: 'send', text: 'Check the rain plan' });
    const unconfirmed = expect(delivery).rejects.toBeInstanceOf(UnconfirmedSend);
    await page.change({ generation: 'reloaded' });
    await unconfirmed;
    await act(async () => vi.advanceTimersByTimeAsync(70_000));

    expect(page.types().filter((type) => type === 'send')).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it('reports when the transcript page does not start and clears the reason on retry', async () => {
  vi.useFakeTimers();
  try {
    const page = renderTranscriptPage({ generation: 'first-attempt' }, { web: false });
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(page.result.current).toMatchObject({ failure: 'startup-timeout' });
    page.rerender({ chatId: 'first', generation: 'retry' });
    expect(page.result.current).toMatchObject({ failure: null });
    page.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('starts initialization when the page becomes ready after the startup timeout', async () => {
  vi.useFakeTimers();
  try {
    const page = renderTranscriptPage();
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(page.result.current.failure).toBe('startup-timeout');
    await page.emit({ type: 'ready' });
    expect(page.result.current.failure).toBeNull();
    expect(page.scripts()[0]).toContain('"type":"init"');
  } finally {
    vi.useRealTimers();
  }
});

it('reports when the ready page has no WebView to receive init', async () => {
  const page = renderTranscriptPage({}, { web: false });
  expect(page.result.current.web.current).toBeNull();
  await page.emit({ type: 'ready' });
  expect(page.result.current.failure).toBe('init-unavailable');
});

it.each([
  { command: 'init', reply: false, expected: 'init-rejected' },
  { command: 'init', reply: undefined, expected: 'init-timeout' },
  { command: 'open-chat', reply: false, expected: 'open-chat' },
  { command: 'open-chat', reply: undefined, expected: 'open-chat' },
])('reports $expected for $command with reply $reply', async ({ command, reply, expected }) => {
  vi.useFakeTimers();
  try {
    const page = renderTranscriptPage();
    await page.emit({ type: 'ready' });
    let requestId = '1';
    if (command === 'open-chat') {
      await page.emit({ type: 'result', requestId, ok: true });
      await page.change({ chatId: 'second' });
      requestId = '2';
    }
    expect(page.scripts().at(-1)).toContain(`"type":"${command}"`);
    if (reply === undefined) {
      await act(async () => vi.advanceTimersByTimeAsync(35000));
    } else {
      await page.emit({ type: 'result', requestId, ok: reply });
    }
    expect(page.result.current.failure).toBe(expected);
  } finally {
    vi.useRealTimers();
  }
});
