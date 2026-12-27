import { AssistantRuntimeProvider, useExternalStoreRuntime, type ThreadMessage } from '@assistant-ui/react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { GuestHeaderSlot } from '../../chat/thread/GuestHeader';
import { closeSharedBot, openSharedSession } from '../api';
import { OpenedBot, SharedBotMain } from '../SharedBotMain';

vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects: [{ id: 'p1', name: 'Garden' }] }) }));
vi.mock('../bots', () => ({
  useSharedBotList: () => ({
    scope: {
      project: { id: 'northwind', name: 'Northwind', membershipId: 'james', role: 'member' },
      account: {
        profile: { id: 'u1', email: 'james@example.test', name: 'James' },
        api: { members: async () => [] },
        transport: () => new Promise(() => undefined),
        signal: new AbortController().signal,
      },
    },
    list: { status: 'ready', bots: [{ id: 'designer', name: 'Shared Designer', workerName: 'Studio Server' }] },
  }),
}));

function Window({ session }: { session: string }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages: [],
    onNew: async () => undefined,
    adapters: { threadList: { threadId: session } },
  });
  return (
    <DaemonPortProvider port={1}>
      <TooltipProvider>
        <AssistantRuntimeProvider runtime={runtime}>
          <GuestHeaderSlot />
          <SharedBotMain>
            <p>The session</p>
          </SharedBotMain>
        </AssistantRuntimeProvider>
      </TooltipProvider>
    </DaemonPortProvider>
  );
}

beforeAll(async () => void (await OpenedBot.load()));

afterEach(() => {
  cleanup();
  act(closeSharedBot);
});

it('shows an opened shared bot in place of the session, and the session again on close', () => {
  render(<Window session="one" />);
  expect(screen.getByText('The session')).toBeVisible();
  act(() => openSharedSession('p1', 'designer', 's1'));
  expect(screen.getByTestId('shared-bot-view')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Switch conversation, now in Garden / Shared Designer' })).toBeVisible();
  expect(screen.queryByText('The session')).toBeNull();
  act(closeSharedBot);
  expect(screen.getByText('The session')).toBeVisible();
});

it('gives the column back when the reader opens another session', () => {
  const { rerender } = render(<Window session="one" />);
  act(() => openSharedSession('p1', 'designer', 's1'));
  rerender(<Window session="two" />);
  expect(screen.queryByTestId('shared-bot-view')).toBeNull();
  expect(screen.getByText('The session')).toBeVisible();
});
