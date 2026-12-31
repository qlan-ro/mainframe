import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { botRowKey, useColumnGuest } from '../../sessions/new-thread/column-guest';
import { linkedByProject, useLinkedChats } from '../../sessions/sidebar/linked-chats';
import { closeSharedBot, openDirectConversation, useOpenBot } from '../api';
import { openBotChat, useWaitingBotChats } from '../listed-chats';
import { SharedBotRows } from '../SharedBotRows';
import { SharedChatSource } from '../SharedChatSource';

const designer = { id: 'designer', name: 'Designer', workerName: 'Studio Server' };
const chat = { kind: 'direct', updatedAt: '2026-12-19T10:00:00Z', waiting: true, offline: false, bot: designer };
const lists = vi.hoisted(() => ({ entries: [] as object[], issues: [] }));

vi.mock('../use-bot-sessions', () => ({ useBotSessions: () => lists }));
vi.mock('../audience', () => ({
  useAudience: () => undefined,
  personName: (_: unknown, id: string) => (id === 'olivia' ? 'Olivia' : 'James'),
}));
vi.mock('../bots', () => {
  const list = { scope: { project: { membershipId: 'james' } }, list: { bots: [], removed: [] } };
  return { useSharedBotList: () => list, useSharedBots: () => [designer] };
});

function Shown() {
  const waiting = useWaitingBotChats();
  return (
    <>
      <output data-testid="waiting">{waiting.map(({ localId, entry }) => `${localId}/${entry.id}`).join()}</output>
      <output data-testid="guest">{useColumnGuest()?.row}</output>
      <SharedBotRows localId="p1" onOpen={() => undefined} />
    </>
  );
}

function open(...entries: object[]) {
  lists.entries = entries;
  render(
    <TooltipProvider>
      <SidebarProvider>
        <SharedChatSource localId="p1" />
        <Shown />
      </SidebarProvider>
    </TooltipProvider>,
  );
}
const rows = () => linkedByProject(useLinkedChats.getState().sources).get('p1') ?? [];

afterEach(() => {
  cleanup();
  act(closeSharedBot);
});

it('lists the person’s own conversation under the bot’s name and marks both rows while it waits', () => {
  open({ ...chat, id: 'own', title: 'Check the logo', membershipId: 'james' });
  expect(rows()).toMatchObject([{ title: 'Designer', state: 'needs-you', person: undefined }]);
  expect(screen.getByTestId('waiting')).toHaveTextContent('p1/own');
  expect(screen.getByRole('button', { name: 'Designer, shared on Studio Server, needs you' })).toBeVisible();
});

it('takes only a chat that goes by the bot’s name for the bot', () => {
  const mine = { ...chat, membershipId: 'james' };
  open(
    { ...mine, id: 'direct', title: 'Check the logo' },
    { ...mine, id: 'asked', kind: 'consult', title: 'Pick a font' },
    { ...mine, id: 'new', kind: 'consult' },
  );
  expect(rows().map(({ title, bot }) => [title, bot])).toEqual([
    ['Designer', true],
    ['Pick a font', false],
    ['Designer', true],
  ]);
});

it('never asks this person to answer a teammate’s bot, nor one that can’t be reached', () => {
  open(
    { ...chat, id: 'theirs', title: 'Pick a font', membershipId: 'olivia' },
    { ...chat, id: 'gone', membershipId: 'james', offline: true },
  );
  expect(rows()[0]).toMatchObject({ title: 'Pick a font', state: 'idle', person: 'Olivia' });
  expect(screen.getByTestId('waiting')).toBeEmptyDOMElement();
  expect(screen.queryByTestId('shared-bot-waits-designer')).toBeNull();
});

it('selects the conversation’s row, whether it was opened from the bot or from the row', () => {
  const own = { ...chat, id: 'own', membershipId: 'james' };
  open(own);
  act(() => openDirectConversation('p1', 'designer'));
  expect(screen.getByTestId('guest')).toHaveTextContent(botRowKey('designer', 'own'));
  act(closeSharedBot);
  act(() => rows()[0]!.open());
  expect(screen.getByTestId('guest')).toHaveTextContent(botRowKey('designer', 'own'));
});

it('opens a kept conversation by itself once its bot is removed', () => {
  openBotChat('p1', { ...chat, id: 'own', bot: { ...designer, removedAt: 'then' } } as never, true);
  expect(useOpenBot.getState().open).toEqual({ localId: 'p1', botId: 'designer', sessionId: 'own' });
});
