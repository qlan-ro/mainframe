/** A message set aside to answer something first: whole in its row, and whole again in the box. */
import {
  aui,
  flush,
  region,
  send,
  switchTo,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { setAside } from '../aside';
import { openChat, startDaemon, stopDaemon } from './every-send-kit';
import { onDisk, restartOutbox } from './outbox-kit';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  vi.restoreAllMocks();
});

const thread = () => aui().threads.getState().mainThreadId;
const row = () => region('main').queryByTestId('composer-set-aside');
const box = () => ({
  text: text(),
  files: aui()
    .composer.getState()
    .attachments.map(({ name }) => name),
  quotes: draftItemsOf(thread()).flatMap((item) => (item.kind === 'quote' ? [item.quote] : [])),
});
const LONG = { text: 'The long answer', files: ['plan.txt'], quotes: ['quoted'] };
const EMPTY = { text: '', files: [], quotes: [] };

async function writeLong() {
  const chat = await openChat();
  await act(() => aui().composer.addAttachment(new File(['abc'], 'plan.txt', { type: 'text/plain' })));
  act(() => useDraftContent.getState().add(thread(), [{ kind: 'quote', quote: 'quoted', note: '' }]));
  await type(LONG.text);
  await flush();
  expect(box()).toEqual(LONG);
  return chat;
}
const aside = async (chat: string) => {
  act(() => void setAside(chat));
  await flush();
};

it('comes back by itself after the short reply, with its file and quote', async () => {
  const chat = await writeLong();
  await aside(chat);
  expect(row()).toHaveTextContent('Set aside' + 'The long answer' + '1 file');
  expect(box()).toEqual(EMPTY);
  await type('Yes, both.');
  await send();
  await flush();
  expect(box()).toEqual(LONG);
  expect(row()).toBeNull();
});

it('comes back sooner from its row, below what is written by then', async () => {
  await aside(await writeLong());
  await type('Yes, both.');
  await act(async () => fireEvent.click(row()!));
  await flush();
  expect(box()).toEqual({ ...LONG, text: 'Yes, both.\n\nThe long answer' });
});

it('stays with its session, and is still aside after the app closed', async () => {
  const chat = await writeLong();
  await aside(chat);
  const here = thread();
  await act(async () => aui().threads.switchToNewThread());
  await flush();
  expect(row()).toBeNull();
  await switchTo(here);
  expect(row()).toHaveTextContent('The long answer');
  expect(onDisk()).toContain('The long answer');
  await act(async () => void (await restartOutbox()));
  await flush();
  expect(row()).toHaveTextContent('The long answer');
  expect(box()).toEqual(EMPTY);
});
