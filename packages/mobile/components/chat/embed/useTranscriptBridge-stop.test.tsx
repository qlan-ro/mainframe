import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { HeldBatchChanged } from '../../../lib/transcript-bridge';
import { useTranscriptBridge } from './useTranscriptBridge';

vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveBaseUrl: async () => 'https://daemon.example',
  getActiveToken: async () => 'fixture-token',
}));

const DOCUMENT = 'http://127.0.0.1:39827/transcript.html';
const image = { name: 'a.png', mediaType: 'image/png', base64: 'aGVsbG8=' };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A page that has opened chat `first` and shows its turn running, so the phone shows Stop. */
async function openPage() {
  const hook = renderHook(
    ({ chatId, generation }: { chatId: string; generation: string }) =>
      useTranscriptBridge(DOCUMENT, chatId, 'light', 1, false, generation),
    { initialProps: { chatId: 'first', generation: 'page' } },
  );
  const injectJavaScript = vi.fn();
  hook.result.current.web.current = { injectJavaScript } as unknown as NonNullable<
    typeof hook.result.current.web.current
  >;
  const emit = (event: object) => hook.result.current.receive(JSON.stringify({ version: 1, ...event }));
  const written = () =>
    injectJavaScript.mock.calls.map(([script]) =>
      JSON.parse(/mainframeTranscriptReceive\?\.\((.*)\); true;$/.exec(script)![1]),
    );
  const ack = (type: string, ok = true) =>
    act(async () => emit({ type: 'result', requestId: written().findLast((c) => c.type === type).requestId, ok }));
  await act(async () => emit({ type: 'ready' }));
  await act(async () => {
    emit({
      type: 'chat-state',
      chatId: 'first',
      load: 'ready',
      runState: 'running',
      canSend: true,
      hasMessages: true,
      queuedCount: 0,
    });
  });
  await ack('init');
  const request = (command: Parameters<typeof hook.result.current.chatRequest>[1], chatId = 'first') => {
    const settled = { value: undefined as unknown };
    const promise = hook.result.current.chatRequest(chatId, command);
    promise.then(
      (value) => (settled.value = value),
      (error) => (settled.value = error),
    );
    return Object.assign(promise, { settled });
  };
  return { ...hook, written, types: () => written().map((c) => c.type), ack, request };
}

it('writes a Stop past a send held by its upload, and settles each on its own acknowledgement', async () => {
  const page = await openPage();
  const send = page.request({ type: 'send', text: 'Look at this', images: [image] });
  const next = page.request({ type: 'send', text: 'Then this' });
  await act(async () => undefined);

  const stop = page.request({ type: 'stop' });
  await act(async () => undefined);
  expect(page.types()).toEqual(['init', 'send', 'stop']);

  await page.ack('stop');
  expect(await stop).toBe(true);
  expect(send.settled.value).toBeUndefined();
  expect(page.types()).toEqual(['init', 'send', 'stop']);

  await page.ack('send');
  expect(await send).toBe(true);
  expect(
    page
      .written()
      .filter((c) => c.type === 'send')
      .map((c) => c.text),
  ).toEqual(['Look at this', 'Then this']);
  await page.ack('send');
  expect(await next).toBe(true);
});

it('times a Stop out on its own while the send it overtook still waits for its reply', async () => {
  const page = await openPage();
  const send = page.request({ type: 'send', text: 'Look at this', images: [image] });
  await act(async () => undefined);
  const stop = page.request({ type: 'stop' });

  await act(async () => vi.advanceTimersByTimeAsync(35_000));
  expect(await stop).toBe(false);
  expect(send.settled.value).toBeUndefined();
  await page.ack('send');
  expect(await send).toBe(true);
});

it('settles every wait when the page resets and writes nothing queued into the replacement page', async () => {
  const page = await openPage();
  const send = page.request({ type: 'send', text: 'Look at this', images: [image] });
  const unconfirmed = expect(send).rejects.toBeInstanceOf(UnconfirmedSend);
  const queued = page.request({ type: 'send', text: 'Then this' });
  await act(async () => undefined);
  const stop = page.request({ type: 'stop' });
  await act(async () => undefined);
  const before = page.written().length;

  await act(async () => page.rerender({ chatId: 'first', generation: 'reloaded' }));
  await unconfirmed;
  expect(await queued).toBe(false);
  expect(await stop).toBe(false);
  await act(async () => page.result.current.receive(JSON.stringify({ version: 1, type: 'ready' })));
  await act(async () => vi.advanceTimersByTimeAsync(70_000));

  expect(
    page
      .written()
      .slice(before)
      .map((c) => c.type),
  ).toEqual(['init']);
});

it('sends a Stop only to the chat the page still has open while a send holds a switch back', async () => {
  const page = await openPage();
  const send = page.request({ type: 'send', text: 'Look at this', images: [image] });
  await act(async () => undefined);
  await act(async () => page.rerender({ chatId: 'second', generation: 'page' }));

  const stop = page.request({ type: 'stop' });
  await act(async () => undefined);
  expect(page.types()).toEqual(['init', 'send', 'stop']);
  await page.ack('stop');
  expect(await stop).toBe(true);

  await page.ack('send');
  expect(await send).toBe(true);
  expect(page.types()).toEqual(['init', 'send', 'stop', 'open-chat']);
  await page.ack('open-chat');
  expect(await page.request({ type: 'stop' })).toBe(false);
  expect(page.types()).toEqual(['init', 'send', 'stop', 'open-chat']);
});

it('drops a held Send a Stop overtook behind an uploading image, and writes a later one', async () => {
  const page = await openPage();
  const rows = [{ messageId: 'a', content: 'Held A' }];
  const image_b = page.request({ type: 'send', text: 'Image B', images: [image] });
  const stale = page.request({ type: 'send-held', chatId: 'first', rows });
  await act(async () => undefined);
  const stop = page.request({ type: 'stop' });
  await act(async () => undefined);
  await page.ack('stop');
  expect(await stop).toBe(true);

  await page.ack('send');
  expect(await image_b).toBe(true);
  await act(async () => undefined);
  expect(stale.settled.value).toBeInstanceOf(HeldBatchChanged);
  expect(page.types()).toEqual(['init', 'send', 'stop']);

  const fresh = page.request({ type: 'send-held', chatId: 'first', rows });
  await act(async () => undefined);
  expect(page.written().at(-1)).toMatchObject({ type: 'send-held', rows });
  await page.ack('send-held');
  expect(await fresh).toBe(true);
});

it('reports a held batch the page found changed', async () => {
  const page = await openPage();
  const held = page.request({ type: 'send-held', chatId: 'first', rows: [{ messageId: 'a', content: 'Held A' }] });
  await act(async () => undefined);
  const id = page.written().at(-1).requestId;
  await act(async () =>
    page.result.current.receive(
      JSON.stringify({ version: 1, type: 'result', requestId: id, ok: false, code: 'held_changed' }),
    ),
  );
  await expect(held).rejects.toBeInstanceOf(HeldBatchChanged);
});
