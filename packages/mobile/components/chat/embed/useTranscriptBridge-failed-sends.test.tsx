/** A sent message is on the phone in exactly one place, its composer or its copy, until the page says it is settled. */
import { chatState, image, renderTranscriptPage } from './transcript-page.test-utils';
import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  composerDraftKey,
  finishSend,
  sendAs,
  startSend,
  updateDraft,
  useComposerDrafts,
} from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

type Page = ReturnType<typeof renderTranscriptPage>;
type State = 'sending' | 'queued' | 'refused' | 'unknown';

const KEY = composerDraftKey('north', 'first');
const TEXT = 'Check the rain plan';
const store = () => useComposerDrafts.getState();
const draft = () => store().drafts[KEY];
const copies = () => Object.keys(store().copies);
const report = (page: Page, sends: object[], chatId = 'first') => page.emit({ type: 'sends', chatId, sends });

beforeEach(() => {
  useServersStore.setState({
    servers: ['north', 'south'].map((id) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 })),
    activeId: 'north',
  });
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
});

/** A page that answered one send, whose message is in `state` there. */
async function pageWithSend(state: State, images = [image], ok = true) {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.ack('init');
  const sent = { text: TEXT, images: images.map((item) => ({ ...item, uri: 'file:///a.png' })) };
  updateDraft(KEY, () => sent);
  startSend(KEY, sent, TEXT);
  const key = sendAs(KEY, TEXT).key;
  const send = page.request({ type: 'send', key, text: TEXT, images });
  await act(async () => undefined);
  await page.ack('send', { ok, ...(!ok && { code: 'send_failed' }), unsettled: { id: key, key, state } });
  expect(await send).toBe(true);
  finishSend(KEY);
  expect(draft()).toBeUndefined();
  expect(copies()).toEqual([key]);
  return { page, key };
}

/** Ends the app and starts it again with what it had stored. */
async function restart() {
  const { storage, name } = useComposerDrafts.persist.getOptions();
  const saved = await storage!.getItem(name!);
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  await storage!.setItem(name!, saved!);
  await act(async () => useComposerDrafts.persist.rehydrate());
}

it.each<{ state: State; ok?: boolean; back: boolean; notice: boolean }>([
  { state: 'sending', back: true, notice: true },
  { state: 'unknown', back: true, notice: true },
  { state: 'refused', back: true, notice: false },
  { state: 'refused', ok: false, back: true, notice: false },
  { state: 'queued', back: false, notice: false },
])(
  'a message left $state when its page goes: back in the composer $back, said to be unconfirmed $notice',
  async (row) => {
    const { page, key } = await pageWithSend(row.state, [image], row.ok);
    await page.change({ generation: 'next' });
    expect(store().notices[KEY]?.unconfirmed === true).toBe(row.notice);
    expect(copies()).toEqual(row.back ? [] : [key]);
    if (!row.back) return expect(draft()).toBeUndefined();
    expect(draft()).toMatchObject({ text: TEXT, images: [image] });
    expect(sendAs(KEY, TEXT).key).toBe(key);
  },
);

it('puts a message back under its own worker, ahead of what was written since, as a new message', async () => {
  const { page, key } = await pageWithSend('refused');
  updateDraft(KEY, () => ({ text: 'Written since', images: [] }));
  useServersStore.setState({ activeId: 'south' });
  await page.change({ generation: 'south' });
  expect(draft()).toMatchObject({ text: `${TEXT}\n\nWritten since`, images: [image] });
  expect(sendAs(KEY, `${TEXT}\n\nWritten since`).key).not.toBe(key);
  await page.change({ generation: 'again' });
  expect(draft()?.text).toBe(`${TEXT}\n\nWritten since`);
});

it('forgets a copy once the page no longer lists it, also with another chat open, and not before', async () => {
  const { page, key } = await pageWithSend('refused');
  await page.change({ chatId: 'second' });
  await page.ack('open-chat');
  await page.emit(chatState({ chatId: 'second' }));
  await report(page, [], 'second');
  await report(page, [{ id: key, key, state: 'sending' }]);
  expect(copies()).toEqual([key]);
  await report(page, []);
  await page.change({ generation: 'next' });
  expect(draft()).toBeUndefined();
  expect(store().notices).toEqual({});
});

it('follows a refused steer to the key it was queued under', async () => {
  const { page, key } = await pageWithSend('sending', []);
  await report(page, [{ id: key, key: 'queued-instead', state: 'unknown' }]);
  await page.change({ generation: 'next' });
  expect(sendAs(KEY, TEXT).key).toBe('queued-instead');
});

it.each([
  { name: 'is in', sends: () => [], text: undefined, kept: 0 },
  { name: 'still waits', sends: (key: string) => [{ id: key, key, state: 'queued' }], text: undefined, kept: 1 },
  { name: 'is nowhere', sends: (key: string) => [{ id: key, key, state: 'unknown' }], text: TEXT, kept: 0 },
])('asks the next page about a message the daemon had queued: it $name', async ({ sends, text, kept }) => {
  const { page, key } = await pageWithSend('queued');
  await page.change({ generation: 'next' });
  await page.emit({ type: 'ready' });
  expect(page.written().at(-1)).toMatchObject({ type: 'init', sends: [{ id: key, key }] });
  await page.ack('init');
  await report(page, sends(key));
  expect(draft()?.text).toBe(text);
  expect(copies()).toHaveLength(kept);
});

it.each([
  { name: 'arrived', state: 'delivered', edit: undefined, text: undefined, kept: 0 },
  { name: 'waits in the queue', state: 'queued', edit: undefined, text: undefined, kept: 1 },
  { name: 'arrived, and its draft was changed since', state: 'delivered', edit: 'More', text: 'More', kept: 0 },
])('asks the next page about a message that is back in the composer: it $name', async ({ state, edit, text, kept }) => {
  const { page, key } = await pageWithSend('unknown');
  await page.change({ generation: 'next' });
  await page.emit({ type: 'ready' });
  expect(page.written().at(-1)).toMatchObject({ type: 'init', sends: [{ id: key, key, returned: true }] });
  await page.ack('init');
  await report(page, []);
  expect(draft()?.text).toBe(TEXT);
  if (edit) updateDraft(KEY, () => ({ text: edit, images: [] }));
  await report(page, [{ id: key, key, state }]);
  expect(draft()?.text).toBe(text);
  expect(copies()).toHaveLength(kept);
  if (!edit) expect(store().notices).toEqual({});
  if (kept) await report(page, [{ id: key, key, state: 'unknown' }]);
  if (kept) expect(draft()).toMatchObject({ text: TEXT, images: [image] });
});

it.each([
  { name: 'text, with its key', images: [], sameKey: true },
  { name: 'text whose photo is gone, as a new message', images: [image], sameKey: false },
])('after the app restarts, has $name', async ({ images, sameKey }) => {
  const { key } = await pageWithSend('unknown', images);
  await restart();
  expect(draft()).toEqual({ text: TEXT, images: [] });
  expect(store().notices[KEY]?.unconfirmed).toBe(true);
  expect(sendAs(KEY, TEXT).key === key).toBe(sameKey);
});

it.each([
  { name: 'cleared and typed again', edits: ['', 'yes'] },
  { name: 'changed and changed back', edits: ['yes, both', 'yes'] },
])('a restored draft $name is a new message', async ({ edits }) => {
  updateDraft(KEY, () => ({ text: 'yes', images: [] }));
  const key = sendAs(KEY, 'yes').key;
  expect(sendAs(KEY, 'yes').key).toBe(key);
  for (const text of edits) updateDraft(KEY, (current) => ({ ...current, text }));
  expect(sendAs(KEY, 'yes').key).not.toBe(key);
});
