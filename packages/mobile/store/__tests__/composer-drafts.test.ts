/** A message that is out survives on its own, whatever its composer, its page or the app does meanwhile. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SelectedImage } from '../../components/chat/Composer';
import { files } from '../../vitest.file-system-mock';
import { unsentMessage } from '../../lib/unsent-message';
import {
  carryDraft,
  composerDraftKey,
  failSend,
  finishSend,
  giveBackSends,
  sendAs,
  startSend,
  updateDraft,
  useComposerDrafts,
} from '../composer-drafts';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
  },
}));

const KEY = composerDraftKey('north', 'garden');
const photo: SelectedImage = { uri: 'file:///fern.png', base64: 'ZmVybg==', mediaType: 'image/png', name: 'fern.png' };
const store = () => useComposerDrafts.getState();
const draft = () => store().drafts[KEY];
const write = (text: string, images: SelectedImage[] = []) => updateDraft(KEY, () => ({ text, images }));
const keyFor = (text: string) => sendAs(KEY, text).key;

function send(text: string, images: SelectedImage[] = []) {
  write(text, images);
  startSend(KEY, { text, images }, text);
  return keyFor(text);
}

/** Ends the app and starts it again with what it had stored; `before` happens ahead of storage being read. */
async function restart(before = () => {}, photosLost = false) {
  await new Promise((resolve) => setTimeout(resolve));
  const saved = disk.get('composer-drafts')!;
  const photos = [...files];
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  for (const [name, data] of photosLost ? [] : photos) files.set(name, data);
  before();
  disk.set('composer-drafts', saved);
  await useComposerDrafts.persist.rehydrate();
}

beforeEach(() => {
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  files.clear();
});

const ENDS = [
  { end: 'fails', over: async () => failSend(KEY), notice: undefined },
  { end: 'ends with the app', over: () => restart(), notice: { unconfirmed: true } },
];
const MEANWHILE = [
  { name: 'unchanged', edits: [], text: 'yes', sameKey: true },
  { name: 'cleared', edits: [''], text: 'yes', sameKey: true },
  { name: 'cleared and written again', edits: ['', 'yes'], text: 'yes', sameKey: false },
  { name: 'changed', edits: ['Water them too'], text: 'yes\n\nWater them too', sameKey: false },
  { name: 'written on', edits: ['yes, and water them'], text: 'yes, and water them', sameKey: false },
];
it.each(ENDS.flatMap((end) => MEANWHILE.map((row) => ({ ...end, ...row }))))(
  'a send that $end is back once, its composer $name',
  async ({ over, notice, edits, text, sameKey }) => {
    const key = send('yes');
    for (const edit of edits) write(edit);
    await over();
    expect(draft()).toEqual({ text, images: [] });
    expect(store().notices[KEY]).toEqual(notice);
    expect(keyFor('yes') === key).toBe(sameKey);
  },
);

it.each([
  { end: 'goes in', over: () => finishSend(KEY), left: undefined },
  { end: 'fails', over: () => failSend(KEY), left: { text: 'yes', images: [photo] } },
])('moves what was written during a send to the new chat at once, and the send then $end', ({ over, left }) => {
  const chat = composerDraftKey('north', 'new-chat');
  const key = send('yes', [photo]);
  write('yes\n\nWater them too', [photo]);
  carryDraft(KEY, chat);
  expect(store().drafts[chat]).toEqual({ text: 'Water them too', images: [] });
  over();
  expect(draft()).toEqual(left);
  if (left) expect(keyFor('yes')).toBe(key);
});

it('gives an earlier message back only after the send its composer has out, in the order they were sent', () => {
  const copy = { id: 'first', key: 'first', state: 'refused' as const, draftKey: KEY };
  const out = () => {
    useComposerDrafts.setState({ copies: { first: { ...copy, draft: { text: 'First', images: [photo] } } } });
    send('Second');
    giveBackSends();
    expect(draft()?.text).toBe('Second');
  };
  out();
  finishSend(KEY);
  expect(draft()).toEqual({ text: 'First', images: [photo] });
  expect(store().copies).toEqual({});

  out();
  failSend(KEY);
  expect(draft()).toEqual({ text: 'First\n\nSecond', images: [photo] });
});

const WITH_PHOTO = [
  { name: 'a send', leave: () => void send('', [photo]), notice: { unconfirmed: true, photosLost: true } },
  { name: 'a draft', leave: () => write('', [photo]), notice: { photosLost: true } },
  {
    name: 'a refused message',
    leave: () => {
      const refused = { id: 'a', key: 'a', state: 'refused' as const, draftKey: KEY };
      useComposerDrafts.setState({ copies: { a: { ...refused, draft: { text: '', images: [photo] } } } });
    },
    notice: { photosLost: true },
  },
];

it.each(WITH_PHOTO)('has the photos of $name back after a restart', async ({ leave }) => {
  leave();
  await restart();
  const { name, mediaType, base64 } = photo;
  expect(draft()?.images).toEqual([{ name, mediaType, base64, uri: expect.stringMatching(/\.png$/) }]);
  expect(store().notices[KEY]?.photosLost).toBeUndefined();
});

it.each(WITH_PHOTO)(
  'says after a restart that the photos of $name are gone when they are',
  async ({ leave, notice }) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    leave();
    await restart(undefined, true);
    expect(draft()).toBeUndefined();
    expect(store().notices[KEY]).toEqual(notice);
  },
);

it('keeps a photo on the phone until nothing holds it, and no longer', async () => {
  write('', [photo]);
  files.set('file:///documents/draft-photos/left-over.png', 'b2xk');
  await restart();
  expect([...files.values()]).toEqual([photo.base64]);
  send('', draft()!.images);
  expect(files.size).toBe(1);
  finishSend(KEY);
  expect(files.size).toBe(0);
});

it('reads the drafts an earlier version of the app stored', async () => {
  write('');
  disk.set('composer-drafts', JSON.stringify({ state: { texts: { [KEY]: 'Save the seeds' } }, version: 0 }));
  await restart();
  expect(draft()?.text).toBe('Save the seeds');
});

const NAMED = 'Referenced session @session[Beds]: /t/beds.jsonl\n\nSee @session[Beds]';
it.each([
  { name: 'a quote alone', text: '', content: '> The frost came early' },
  { name: 'a quote and text', text: 'Why? ', content: '> The frost came early\n\nWhy?' },
  { name: 'text that names a session', text: 'See @Beds', content: NAMED },
])('has all of $name back after a failed send and a restart, as the same message', async ({ text, content }) => {
  write(text);
  startSend(KEY, { text, images: [] }, content);
  const key = keyFor(content);
  failSend(KEY);
  await restart();
  expect(draft()?.text.trim()).toBe(content);
  expect(keyFor(content)).toBe(key);
});

it.each([
  { name: 'a quote', content: '> Frost\n\nSee @Beds', back: '> Frost\n\nSee @Beds and the pots' },
  { name: 'a named session', content: NAMED, back: `${NAMED}\n\nand the pots` },
])('keeps $name of a failed message that was written on meanwhile', ({ content, back }) => {
  startSend(KEY, { text: 'See @Beds', images: [photo] }, content);
  write('See @Beds and the pots');
  failSend(KEY);
  expect(draft()).toEqual({ text: back, images: [photo] });
});

it('joins what was written before storage was read to the stored draft, as a new message', async () => {
  write('yes');
  const key = keyFor('yes');
  await restart(() => write('and water them'));
  expect(draft()?.text).toBe('yes\n\nand water them');
  expect(store().sentAs[KEY]).toBeUndefined();
  expect(keyFor('yes')).not.toBe(key);
});

it.each([
  { name: 'did not go out', over: async () => failSend(KEY), unsure: false },
  { name: 'had no answer', over: async () => failSend(KEY, true), unsure: true },
  { name: 'was out when the app ended', over: () => restart(), unsure: true },
])('tells the list about a message that $name, until it is changed', async ({ over, unsure }) => {
  send('Save the seeds');
  expect(unsentMessage(store(), KEY)).toBeUndefined();
  await over();
  expect(unsentMessage(store(), KEY)).toMatchObject({ text: 'Save the seeds', unsure });
  write('');
  expect(unsentMessage(store(), KEY)).toBeUndefined();
});
