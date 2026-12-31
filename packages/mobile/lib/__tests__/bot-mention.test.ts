import { expect, it } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { botMentionNote, mentionableBots } from '../bot-mention';

const directory = {
  bots: [
    { name: 'Coordinator', chatId: 'home', removedAt: null },
    { name: 'Iris', chatId: 'ideas', removedAt: null },
    { name: 'Finch (docs)', chatId: null, removedAt: null },
    { name: 'Old', chatId: 'old', removedAt: '2026-12-01T00:00:00Z' },
  ],
} as BotDirectory;
const note = (text: string, chatId = 'home') => botMentionNote(text, mentionableBots(directory, [], chatId));

it('says that a mentioned bot gets nothing, and where to ask it', () => {
  expect(note('Ask @iris, please')).toBe('Iris won’t see this message. To ask Iris, open Iris from Projects.');
  expect(note('@Finch (docs) which date?')).toBe(
    'Finch (docs) won’t see this message. To ask Finch (docs), mention it in Mainframe on your computer.',
  );
});

it.each(['Mail me@iris.example', '@irises', 'Iris', '@Coordinator hello', '@Old hello'])(
  'stays quiet for %s',
  (text) => {
    expect(note(text)).toBeUndefined();
  },
);
