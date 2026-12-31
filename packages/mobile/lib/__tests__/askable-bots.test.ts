import { expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ getProjectBots: vi.fn() }));

import { getProjectBots } from '../api';
import { readAskableBots } from '../askable-bots';
import { botMentionNote, mentionableBots } from '../bot-mention';

const directory = (...bots: object[]) => ({ bots, removed: [] }) as unknown as BotDirectory;
const PROJECT = directory({ name: 'Iris', chatId: 'i' });
const PERSON = directory(
  { name: 'Personal assistant', coordinator: true, chatId: 'a' },
  { name: 'Finch', coordinator: false, chatId: 'f' },
);
const noteFor = async (text: string) => botMentionNote(text, mentionableBots(await readAskableBots('p'), [], 'c'));

it('says in a project’s chat where to ask a bot without a project, and doesn’t name the assistant', async () => {
  vi.mocked(getProjectBots).mockImplementation(async (id) => (id === 'p' ? PROJECT : PERSON));
  expect(await noteFor('@Finch is it ready?')).toBe(
    'Finch won’t see this message. To ask Finch, open Finch from Projects.',
  );
  expect(await noteFor('@Personal assistant hello')).toBeUndefined();
});

it('keeps the project’s own bots on a worker that has none without a project', async () => {
  vi.mocked(getProjectBots).mockImplementation(async (id) => {
    if (id === 'p') return PROJECT;
    throw new Error('Not found');
  });
  expect(await noteFor('@Iris is it ready?')).toContain('Iris won’t see this message.');
});
