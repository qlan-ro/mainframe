import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ComputerState } from '@qlan-ro/mainframe-types';

const daemon = vi.hoisted(() => ({ state: {} as object, stop: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => ({
  getComputerState: async () => daemon.state,
  stopComputer: (chatId: string) => daemon.stop(chatId) as unknown,
}));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: { onEvent: () => () => {} } }));

import { useChatComputer } from '../../../hooks/useChatComputer';
import { useToastStore } from '../../../store/toast';
import { ComputerStrip } from '../ComputerStrip';

const active: ComputerState = { state: 'active', app: { name: 'Notes', bundleId: 'n' }, mode: 'seeOnly' };
const Chat = ({ chatId }: { chatId: string }) => <ComputerStrip {...useChatComputer(chatId)} />;

beforeEach(() => {
  daemon.stop.mockReset();
});

it.each([
  ['an app', { state: 'waitingForApproval' }, 'Approve an app on the Mac’s screen'],
  ['one press', { ...active, pressWaiting: true }, 'Approve one press in Notes on the Mac’s screen'],
])('sends the person to the Mac to approve %s, with only Stop to press here', async (_, state, title) => {
  daemon.state = state;
  render(<Chat chatId="waits" />);
  const strip = await screen.findByTestId('chat-computer-strip');
  expect(strip.textContent).toContain(title);
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Stop']);
});

it('stops the app and then says so until it is read', async () => {
  daemon.state = active;
  daemon.stop.mockImplementation(async () => {
    daemon.state = { state: 'stopped', reason: 'person' };
  });
  render(<Chat chatId="stops" />);
  const stop = await screen.findByTestId('chat-computer-stop');
  expect(screen.getByTestId('chat-computer-strip').textContent).toContain(
    'Using Notes on the MacThe agent can only see it.',
  );
  fireEvent.click(stop);
  await waitFor(() => expect(screen.getByTestId('chat-computer-strip').textContent).toContain('You stopped'));
  expect(daemon.stop).toHaveBeenCalledExactlyOnceWith('stops');
  act(() => fireEvent.click(screen.getByTestId('chat-computer-dismiss')));
  expect(screen.queryByTestId('chat-computer-strip')).toBeNull();
});

it('keeps Stop and says so when stopping failed', async () => {
  daemon.state = active;
  daemon.stop.mockRejectedValue(new Error('offline'));
  render(<Chat chatId="fails" />);
  fireEvent.click(await screen.findByTestId('chat-computer-stop'));
  await waitFor(() => expect(JSON.stringify(useToastStore.getState())).toContain('Could not stop Computer Use'));
  expect(screen.getByTestId('chat-computer-stop').textContent).toBe('Stop');
});
