import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { botRowKey, useColumnGuest } from '../../sessions/new-thread/column-guest';
import { linkedByProject, useLinkedChats } from '../../sessions/sidebar/linked-chats';
import { closeSharedBot, useOpenBot } from '../api';
import { openBotChat, useWaitingBotChats } from '../listed-chats';
import { BotFaces } from '../../projects/BotFaces';
import { useSharedFaces } from '../shared-faces';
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
  return { useSharedBotList: () => list, useAllSharedBots: () => ({ p1: { bots: [designer] } }) };
});

function Shown() {
  const waiting = useWaitingBotChats();
  return (
    <>
      <output data-testid="waiting">{waiting.map(({ localId, entry }) => `${localId}/${entry.id}`).join()}</output>
      <output data-testid="guest">{useColumnGuest()?.row}</output>
      <BotFaces label="Bots" bots={useSharedFaces().get('p1') ?? []} />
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

it('lists the person’s own conversation under the bot’s name and marks its face while it waits', () => {
  open({ ...chat, id: 'own', title: 'Check the logo', membershipId: 'james' });
  expect(rows()).toMatchObject([{ title: 'Designer', state: 'needs-you', person: undefined }]);
  expect(screen.getByTestId('waiting')).toHaveTextContent('p1/own');
  expect(screen.getByRole('button', { name: 'Designer, shared, needs you' })).toBeVisible();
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
  expect(screen.getByRole('button', { name: 'Designer, shared' })).toBeVisible();
});

it('selects the conversation’s row, whether it was opened from the bot or from the row', () => {
  const own = { ...chat, id: 'own', membershipId: 'james' };
  open(own);
  fireEvent.click(screen.getByTestId('bot-face-shared:designer'));
  expect(screen.getByTestId('guest')).toHaveTextContent(botRowKey('designer', 'own'));
  expect(screen.getByRole('button', { current: true })).toHaveAccessibleName(/^Designer/);
  act(closeSharedBot);
  act(() => rows()[0]!.open());
  expect(screen.getByTestId('guest')).toHaveTextContent(botRowKey('designer', 'own'));
});

it('opens a kept conversation by itself once its bot is removed', () => {
  openBotChat('p1', { ...chat, id: 'own', bot: { ...designer, removedAt: 'then' } } as never, true);
  expect(useOpenBot.getState().open).toEqual({ localId: 'p1', botId: 'designer', sessionId: 'own' });
});
