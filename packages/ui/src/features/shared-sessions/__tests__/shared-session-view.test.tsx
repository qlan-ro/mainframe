import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SharedSessionView } from '../SharedSessionView';
import type { FollowStatus, SharedStreamEvent } from '../types';
import { makeFrame, makeShare } from './fixtures';

const share = makeShare();

function open(options: { onOpenFork?: () => void; fork?: () => Promise<void> } = {}) {
  let send!: (event: SharedStreamEvent) => void;
  const fork = vi.fn(options.fork ?? (async () => undefined));
  const port = {
    subscribe: (_: unknown, receive: typeof send) => {
      send = receive;
      return () => undefined;
    },
    fork,
  };
  render(
    <TooltipProvider>
      <SharedSessionView port={port} share={share} owner="James" onOpenFork={options.onOpenFork} />
    </TooltipProvider>,
  );
  return { fork, send: (event: SharedStreamEvent) => act(() => send(event)) };
}

it('shows the live conversation without anything that acts on this machine', async () => {
  const user = userEvent.setup();
  const { send } = open();
  const reply = 'Read **this** [plan](file:///etc/hosts) ![chart](https://tracker.test/p.png)';
  send(
    makeFrame({
      rows: [
        { id: '0', role: 'user', text: 'Draft it', complete: true },
        { id: '1', role: 'tool', text: 'Read\nSpring launch', complete: true },
        { id: '2', role: 'assistant', text: reply, complete: true },
      ],
    }),
  );
  expect(screen.getByRole('heading', { name: 'Launch copy' })).toBeVisible();
  expect(screen.getByTestId('shared-session-live')).toBeVisible();
  const conversation = within(screen.getByTestId('shared-transcript'));
  expect(conversation.getByText('this').tagName).toBe('STRONG');
  expect(conversation.queryByRole('link')).toBeNull();
  expect(conversation.queryByRole('img')).toBeNull();
  expect(conversation.queryByRole('textbox')).toBeNull();

  expect(conversation.queryByText('Spring launch')).toBeNull();
  await user.click(conversation.getByRole('button', { name: 'Read' }));
  expect(conversation.getByText('Spring launch')).toBeVisible();
});

it.each<[FollowStatus, string]>([
  ['connecting', 'Waiting for James’s worker.'],
  ['offline', 'James’s worker is offline'],
  ['disconnected', 'Can’t reach Mainframe Cloud'],
  ['ended', 'James no longer shares this session with you.'],
  ['removed', 'You no longer have access'],
  ['key-changed', 'This worker’s key changed'],
])('hides the title and the conversation when %s, and says why', (status, text) => {
  const { send } = open();
  send(makeFrame());
  send(status);
  expect(screen.getByRole('status')).toHaveTextContent(text);
  expect(screen.queryByText('Launch copy')).toBeNull();
  expect(screen.queryByTestId('shared-transcript')).toBeNull();
  expect(screen.queryByTestId('shared-session-fork')).toBeNull();
});

it('forks once a turn is finished, and says when the fork could not be saved', async () => {
  const user = userEvent.setup();
  const { send, fork } = open({ fork: async () => Promise.reject(new Error('The worker is busy.')) });
  send(makeFrame({ rows: [{ id: '0', role: 'user', text: 'Hi', complete: false }] }));
  expect(screen.getByTestId('shared-session-fork')).toBeDisabled();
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
