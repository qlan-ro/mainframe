import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { GuestHeaderSlot } from '../../chat/thread/GuestHeader';
import { SharedSessionView } from '../SharedSessionView';
import type { FollowStatus, SharedStreamEvent } from '../types';
import { makeFrame, makeShare } from './fixtures';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p-local', name: 'Garden' }] }),
}));
vi.mock('../../sessions/runtime/use-worker-index', async (original) => ({
  ...(await original<object>()),
  useOwnListReady: () => true,
}));

const share = makeShare({ title: 'Pricing copy' });

function open(options: { onOpenFork?: () => void; fork?: () => Promise<void> } = {}) {
  let send!: (event: SharedStreamEvent) => void;
  const fork = vi.fn(options.fork ?? (async () => undefined));
  const port = {
    subscribe: (_: unknown, receive: typeof send) => {
      send = receive;
      return () => undefined;
    },
    fork,
    trust: async () => undefined,
  };
  render(
    <TooltipProvider>
      <GuestHeaderSlot />
      <SharedSessionView port={port} share={share} projectId="p-local" owner="James" onOpenFork={options.onOpenFork} />
    </TooltipProvider>,
  );
  return { fork, send: (event: SharedStreamEvent) => act(() => send(event)) };
}

it('goes by the listed title until the conversation opens, and drops it when access ends', () => {
  const { send } = open();
  const named = (name: string) => screen.getByRole('button', { name: `Switch conversation, now in Garden / ${name}` });
  expect(named('Pricing copy')).toBeVisible();
  send(makeFrame({ title: 'Pricing copy, final' }));
  expect(named('Pricing copy, final')).toBeVisible();
  send('ended');
  expect(named('Shared session')).toBeVisible();
});

it('shows the live conversation without anything that acts on this machine', async () => {
  const user = userEvent.setup();
  const { send } = open();
  const reply = 'Read **this** [plan](file:///etc/hosts) ![chart](https://tracker.test/p.png)';
  send(
    makeFrame({
      rows: [
        { id: '0', role: 'user', text: 'Draft it', complete: true },
        { id: '1', role: 'tool', text: 'Read\nSpring launch', complete: true, failed: false },
        { id: 'edit', role: 'tool', text: 'Edit\nChanged heading', complete: true, failed: false },
        { id: 'build', role: 'tool', text: 'Bash\nMissing file', complete: true, failed: true },
        { id: '2', role: 'assistant', text: reply, complete: true },
      ],
    }),
  );
  expect(screen.getByRole('button', { name: 'Switch conversation, now in Garden / Launch copy' })).toBeVisible();
  expect(screen.getByTestId('chat-header-note')).toHaveTextContent('Shared by James · Read-only');
  expect(screen.getByTestId('shared-session-live')).toBeVisible();
  const conversation = within(screen.getByTestId('shared-transcript'));
  expect(conversation.getByText('this').tagName).toBe('STRONG');
  expect(conversation.queryByRole('link')).toBeNull();
  expect(conversation.queryByRole('img')).toBeNull();
  expect(conversation.queryByRole('textbox')).toBeNull();

  expect(conversation.getByText('Missing file')).toBeVisible();
  expect(conversation.queryByText(/Spring launch/)).toBeNull();
  await user.click(conversation.getByRole('button', { name: /Read 1 file, edited 1 file/ }));
  expect(conversation.getByText(/Spring launch/)).toBeVisible();
});

it('keeps every step on its own line when the sharer’s worker does not say which failed', () => {
  const { send } = open();
  const step = (id: string, text: string) => ({ id, role: 'tool' as const, text, complete: true });
  send(makeFrame({ rows: [step('1', 'Bash\nok'), step('2', 'Bash\nexit 1')] }));
  const steps = within(screen.getByTestId('shared-transcript')).getAllByRole('button');
  expect(steps.map((row) => row.textContent)).toEqual(['Ran 1 command', 'Ran 1 command']);
});

const NOT_YET = 'Fork privately. You can fork once the conversation is open';
it.each<[FollowStatus, string, string | null]>([
  ['connecting', 'Waiting for James’s worker.', NOT_YET],
  ['offline', 'James’s worker is offline', NOT_YET],
  ['disconnected', 'Can’t reach Mainframe Cloud', NOT_YET],
  ['ended', 'James no longer shares this session with you.', null],
  ['changed', 'James’s session no longer holds the conversation that was shared with you', null],
  ['removed', 'You no longer have access', null],
])('hides the title and the conversation when %s, and says why', (status, text, fork) => {
  const { send } = open();
  send(makeFrame());
  send(status);
  expect(screen.getByRole('status')).toHaveTextContent(text);
  expect(screen.queryByText('Launch copy')).toBeNull();
  expect(screen.queryByTestId('shared-transcript')).toBeNull();
  expect(screen.queryByTestId('shared-session-live')).toBeNull();
  expect(screen.queryByTestId('shared-session-fork')?.getAttribute('aria-label') ?? null).toBe(fork);
});

it('forks once a turn is finished, and says when the fork could not be saved', async () => {
  const user = userEvent.setup();
  const { send, fork } = open({ fork: async () => Promise.reject(new Error('The worker is busy.')) });
  send(makeFrame({ rows: [{ id: '0', role: 'user', text: 'Hi', complete: false }] }));
  await user.click(screen.getByTestId('shared-session-fork'));
  expect(fork).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('Working…');

  send(makeFrame({ revision: 'rev-2' }));
  await user.click(screen.getByTestId('shared-session-fork'));
  expect(fork).toHaveBeenCalledWith(share, 'rev-2');
  expect(await screen.findByTestId('shared-session-fork-error')).toHaveTextContent('The worker is busy.');
});

it('keeps the way to an existing fork after sharing ends', async () => {
  const onOpenFork = vi.fn();
  const { send } = open({ onOpenFork });
  send('ended');
  await userEvent.click(screen.getByTestId('shared-session-open-fork'));
  expect(onOpenFork).toHaveBeenCalled();
});
