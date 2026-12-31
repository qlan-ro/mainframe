/** What the message box of a bot's chat says. The chat's extras are a fake. */
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { resetBotDirectories } from '../../../projects/bot-directory';
import { useDirectory } from '../../../projects/bot-listings';

const chat = vi.hoisted(() => ({ now: {} as object }));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select({ state: { chatConfig: chat.now } }),
}));

const { useRecipientAsk } = await import('../use-recipient');

const listing = (...bots: object[]) => ({ data: { bots } as unknown as BotDirectory, loading: false });
afterEach(() => {
  resetBotDirectories();
});

it.each([
  ['the personal assistant', { id: 'home', projectId: 'scratch', noProject: true }, 'Message Personal assistant'],
  ['a project’s coordinator', { id: 'main', projectId: 'p1' }, 'Message Coordinator'],
  ['another bot', { id: 'review', projectId: 'p1' }, 'Message Reviewer'],
  ['an ordinary session', { id: 'work', projectId: 'p1' }, undefined],
])('asks %s by name', (_, now, ask) => {
  chat.now = now;
  useDirectory.setState({
    entries: new Map([
      [NO_PROJECT, listing({ id: 'b0', name: 'Personal assistant', coordinator: true, chatId: 'home' })],
      [
        'p1',
        listing(
          { id: 'b1', name: 'Coordinator', coordinator: true, chatId: 'main' },
          { id: 'b2', name: 'Reviewer', coordinator: false, chatId: 'review' },
        ),
      ],
    ]),
  });
  expect(renderHook(() => useRecipientAsk()).result.current).toBe(ask);
});
