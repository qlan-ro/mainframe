/** Leaving a new session with something written in it, over the real runtime: it is there on the way back. */
import {
  contentOf,
  draftRow,
  EMPTY,
  fill,
  flush,
  mount,
  openDraft,
  send,
  switchTo,
  type,
} from './sessions-runtime-fixture';
import { act, fireEvent } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { useRecentChatNavigation } from '@/features/recent-chats/use-recent-chats';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useDraftReturnTarget } from '../../new-thread/use-draft-return-target';
import { getDraftConfig } from '../draft-config';

function Keys() {
  useShortcutDispatcher();
  useRecentChatNavigation();
  return null;
}
const goBack = async () => {
  act(() => void fireEvent.keyDown(window, { code: 'Tab', key: 'Tab', ctrlKey: true }));
  await flush();
};
const quote = (id: string) =>
  act(() => useDraftContent.getState().add(id, [{ kind: 'quote', quote: 'only a quote', note: '' }]));
const chooseFile = (id: string) =>
  act(() =>
    useFileReferences.getState().choose(id, { reference: { name: 'brief.md', text: 'the brief' }, workerId: 'studio' }),
  );

beforeEach(() => useRecentChats.setState({ chats: [] }));

async function openChatThenDraft() {
  mount(<Keys />);
  const chat = await openDraft();
  await type('sent');
  await send();
  return { chat, draft: await openDraft() };
}

it.each<[string, (id: string) => unknown]>([
  ['text', () => type('half a thought')],
  ['a quote', quote],
  ['a chosen file', chooseFile],
  ['one of everything', fill],
])('keeps a new session holding %s, and the way back to it', async (_what, write) => {
  const { chat, draft } = await openChatThenDraft();
  await write(draft);
  const written = contentOf(draft);
  await goBack();
  expect(draftRow()).toMatchObject({ model: { newThreadId: draft }, selected: false });
  await goBack();
  expect(contentOf(draft)).toEqual(written);
  expect(draftRow().selected).toBe(true);
  expect(getDraftConfig(draft)).toBeDefined();
  expect(chat).not.toBe(draft);
});

it('leaves nothing of a discarded session to the next one, which takes its slot', async () => {
  const { chat, draft } = await openChatThenDraft();
  await fill(draft);
  expect(contentOf(draft)).toMatchObject({ text: 'compare @Prior', files: ['notes.txt'] });
  useDraftReturnTarget.getState().setReturnTarget(chat);
  await act(async () => draftRow().onDiscard());
  await flush();
  expect(await openDraft()).toBe(draft);
  expect(contentOf(draft)).toEqual(EMPTY);
});

it.each<[string, () => unknown]>([
  ['never written in', () => undefined],
  ['emptied again', async () => (await type('no'), type('  '))],
])('drops a new session %s', async (_what, write) => {
  const { chat, draft } = await openChatThenDraft();
  await write();
  await switchTo(chat);
  expect(getDraftConfig(draft)).toBeUndefined();
  expect(draftRow().model).toBeNull();
});
