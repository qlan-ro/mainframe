/** What the message box of a bot's chat says. The chat's extras are a fake. */
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { resetBotDirectories } from '../../../projects/bot-directory';
import { useDirectory } from '../../../projects/bot-listings';
import { resetProjectsStore, useProjectsStore } from '@/store/projects';

const chat = vi.hoisted(() => ({ now: {} as object }));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select({ state: { chatConfig: chat.now } }),
}));

vi.mock('@/features/sessions/sidebar/use-merged-projects', () => ({ useMergedProjects: (own: object[]) => own }));

const { useRecipient } = await import('../use-recipient');

const listing = (...bots: object[]) => ({ data: { bots } as unknown as BotDirectory, loading: false });
afterEach(() => {
  resetBotDirectories();
  resetProjectsStore();
});

it.each([
  ['the personal assistant', { id: 'home', projectId: 'scratch', noProject: true }, 'Ask your assistant'],
  ['a project’s coordinator', { id: 'main', projectId: 'p1' }, 'Ask Atlas about Storefront redesign'],
  ['another bot', { id: 'review', projectId: 'p1' }, 'Message Reviewer'],
  ['an ordinary session', { id: 'work', projectId: 'p1' }, undefined],
])('asks %s by name', (_, now, ask) => {
  chat.now = now;
  useProjectsStore.setState({
    projects: [{ id: 'p1', name: 'Storefront redesign', path: '/p1' }] as never,
    loading: false,
    listed: true,
  });
  useDirectory.setState({
    entries: new Map([
      [MY_WORK, listing({ id: 'b0', name: 'Atlas', coordinator: true, chatId: 'home' })],
      [
        'p1',
        listing(
          { id: 'b1', name: 'Atlas', coordinator: true, chatId: 'main' },
          { id: 'b2', name: 'Reviewer', coordinator: false, chatId: 'review' },
        ),
      ],
    ]),
  });
  expect(renderHook(() => useRecipient()).result.current?.ask).toBe(ask);
});
