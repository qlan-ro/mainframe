import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { HeldBatchChanged } from '../../../lib/transcript-bridge';
import { chatState, image, renderTranscriptPage } from './transcript-page.test-utils';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A page that has opened chat `first` and shows its turn running, so the phone shows Stop. */
async function openPage() {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.emit(chatState({ runState: 'running', hasMessages: true }));
  await page.ack('init');
  return page;
}

it('writes a Stop past a send held by its upload, and settles each on its own acknowledgement', async () => {
  const page = await openPage();
  const send = page.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
  const next = page.request({ type: 'send', key: 'k1', text: 'Then this' });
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
  const send = page.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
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
  const send = page.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
  const unconfirmed = expect(send).rejects.toBeInstanceOf(UnconfirmedSend);
  const queued = page.request({ type: 'send', key: 'k1', text: 'Then this' });
  await act(async () => undefined);
  const stop = page.request({ type: 'stop' });
  await act(async () => undefined);
  const before = page.written().length;

  await page.change({ generation: 'reloaded' });
  await unconfirmed;
  expect(await queued).toBe(false);
  expect(await stop).toBe(false);
  await page.emit({ type: 'ready' });
  await act(async () => vi.advanceTimersByTimeAsync(70_000));

  expect(
    page
      .written()
      .slice(before)
      .map((c) => c.type),
  ).toEqual(['init']);
});

it('opens another chat past a send held by its upload, and sends and stops only there', async () => {
  const page = await openPage();
  const upload = page.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
  await act(async () => undefined);
  await page.change({ chatId: 'second' });
  expect(page.types()).toEqual(['init', 'send', 'open-chat']);
  await page.ack('open-chat');
  await page.emit(chatState({ chatId: 'second', hasMessages: true }));
  expect(page.result.current.state).toMatchObject({ chatId: 'second', hasMessages: true });

  expect(await page.request({ type: 'stop' })).toBe(false);
  const other = page.request({ type: 'send', key: 'k1', text: 'Meanwhile' }, 'second');
  await act(async () => undefined);
  expect(page.types()).toEqual(['init', 'send', 'open-chat', 'send']);
  await page.ack('send');
  expect(await other).toBe(true);
  expect(upload.settled.value).toBeUndefined();

  await page.change({ chatId: 'first' });
  expect(page.written().at(-1)).toMatchObject({ type: 'open-chat', chatId: 'first' });
  await page.emit({ type: 'result', requestId: page.written()[1].requestId, ok: true });
  expect(await upload).toBe(true);
});

it('keeps a chat open for the queue edit that waits behind its upload', async () => {
  const page = await openPage();
  const upload = page.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
  const edit = page.request({ type: 'edit-queued', chatId: 'first', messageId: 'q1', text: 'Reworded' });
  await page.change({ chatId: 'second' });
  expect(page.types()).toEqual(['init', 'send']);

  await page.ack('send');
  expect(await upload).toBe(true);
  expect(page.types()).toEqual(['init', 'send', 'edit-queued']);
  await page.ack('edit-queued');
  expect(await edit).toBe(true);
  expect(page.types()).toEqual(['init', 'send', 'edit-queued', 'open-chat']);
});

it('drops a held Send a Stop overtook behind an uploading image, and writes a later one', async () => {
  const page = await openPage();
  const rows = [{ messageId: 'a', content: 'Held A' }];
  const image_b = page.request({ type: 'send', key: 'k1', text: 'Image B', images: [image] });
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
  await page.ack('send-held', { ok: false, code: 'held_changed' });
  await expect(held).rejects.toBeInstanceOf(HeldBatchChanged);
});
