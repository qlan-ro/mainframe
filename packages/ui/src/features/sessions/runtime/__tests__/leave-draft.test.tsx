/** Leaving a new session with something written in it, over the real runtime: it is there on the way back. */
import { contentOf, draftRow, fill, flush, mount, openDraft, send, switchTo, type } from './sessions-runtime-fixture';
import { act, fireEvent } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { useRecentChatNavigation } from '@/features/recent-chats/use-recent-chats';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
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
  act(() => useComposerSegments.getState().append(id, { quote: 'only a quote', liveText: '' }));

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
