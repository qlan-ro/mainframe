/** The person's own chats with a shared bot: where the app shows them, and what a refused question says. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { ConsultRefused } from '../../chat/composer/bot-mentions';
import { useNeedsYou } from '../../needs-you/use-needs-you';
import { neededIn } from '../../needs-you/needs-you';
import { cloud, signIn, signOut } from '../../projects/settings/__tests__/cloud-net';
import { useLinkedChats } from '../../sessions/sidebar/linked-chats';
import { useWaitingCount } from '../../sessions/sidebar/use-waiting-count';
import { closeSharedBot, sendSharedConsult, useOpenBot } from '../api';
import { SharedChatSource } from '../SharedChatSource';

const link = vi.hoisted(() => ({ sessions: vi.fn(), send: vi.fn(), close: vi.fn() }));
vi.mock('../shared-link', () => ({ shareLink: () => link }));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const chat = (id: string, over: Partial<BotSessionSummary> = {}): BotSessionSummary => ({
  id,
  membershipId: 'mem-olivia',
  kind: 'direct',
  title: `Chat ${id}`,
  running: false,
  waiting: false,
  updatedAt: '2026-12-22T10:00:00Z',
  ...over,
});

beforeEach(() => signIn('member'));
afterEach(() => {
  act(() => {
    signOut();
    closeSharedBot();
  });
  link.sessions.mockReset();
  link.send.mockReset();
});

function sidebar() {
  const view = renderHook(
    () => ({
      rows: Object.values(useLinkedChats((s) => s.sources)).flatMap(({ rows }) => rows),
      needs: useNeedsYou(),
      count: useWaitingCount(),
    }),
    {
      wrapper: ({ children }) => (
        <>
          <SharedChatSource localId="p" />
          {children}
        </>
      ),
    },
  );
  return view.result;
}

it('keeps an own chat in the sidebar and in Needs you while the bot waits, and drops it once it is done', async () => {
  link.sessions.mockResolvedValue([
    chat('own', { waiting: true, running: true }),
    chat('asked', { kind: 'consult', running: true, title: 'Which grey?' }),
    chat('answered', { kind: 'consult' }),
    chat('theirs', { membershipId: 'mem-james', waiting: true }),
  ]);
  const result = sidebar();
  await waitFor(() => expect(result.current.rows).toHaveLength(3));
  expect(result.current.rows.map(({ title, state }) => [title, state])).toEqual([
    ['Designer', 'needs-you'],
    ['Which grey?', 'running'],
    ['Chat theirs', 'idle'],
  ]);
  const here = neededIn(result.current.needs, 'p', undefined, () => undefined);
  expect(here).toMatchObject([{ kind: 'bot', title: 'Designer' }]);
  expect(neededIn(result.current.needs, 'other', undefined, () => undefined)).toEqual([]);
  expect(result.current.count).toBe(1);
  act(() => here[0]?.kind === 'bot' && here[0].open());
  expect(useOpenBot.getState().open).toEqual({ localId: 'p', botId: 'shared', sessionId: 'own' });
});

it('lists no own chat that is done', async () => {
  link.sessions.mockResolvedValue([chat('own'), chat('theirs', { membershipId: 'mem-james' })]);
  const result = sidebar();
  await waitFor(() => expect(result.current.rows.map(({ title }) => title)).toEqual(['Chat theirs']));
  expect(result.current.needs).toEqual([]);
});

it('says why the worker refused a question, in the worker’s own words', async () => {
  const busy = 'Designer is still answering 8 of your questions. Wait for one or stop it, then send again.';
  link.send.mockRejectedValue(new CloudError(409, 'conflict', busy));
  const sent = sendSharedConsult('p', cloud.bot, 'Which grey?', 'request-1');
  await expect(sent).rejects.toEqual(new ConsultRefused(busy));
});
