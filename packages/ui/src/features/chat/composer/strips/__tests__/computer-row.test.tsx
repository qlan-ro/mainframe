/** The Mac app a chat uses or asks for: always in view with its Stop, then how it ended. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ComputerState, DaemonEvent } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { daemonWs } from '@/lib/daemon/ws-client';
import { emitUserSent } from '../../../controller/user-sent';
import { entry, mfToast, mockActivity, renderStrip, rowIds, setGates } from './activity-strip-test-harness';
import { ComputerStrip } from '../ComputerRow';

const daemon = vi.hoisted(() => ({ state: { state: 'ready' } as object, stop: vi.fn() }));
vi.mock('@/lib/api/computer', () => ({
  computerApi: { state: async () => daemon.state, stop: (chatId: string) => daemon.stop(chatId) as unknown },
}));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: object) => unknown) => select({ state: { chatId: 'side-1' } }),
}));

const active: ComputerState = {
  state: 'active',
  app: { name: 'Notes', bundleId: 'com.apple.Notes' },
  mode: 'seeAndControl',
};
const heard = new Set<(event: DaemonEvent) => void>();
let chats = 0;

async function become(state: ComputerState, chatId: string) {
  daemon.state = state;
  await act(async () => heard.forEach((listener) => listener({ type: 'computer.updated', chatId })));
}

beforeEach(() => {
  heard.clear();
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    heard.add(listener);
    return () => heard.delete(listener);
  });
  daemon.state = { state: 'ready' };
  mockActivity.chatId = `chat-${++chats}`;
});

it('asks for the approval on the Mac, then says which app is in use and how, always with Stop', async () => {
  const { container } = renderStrip();
  expect(container).toBeEmptyDOMElement();

  await become({ state: 'waitingForApproval' }, mockActivity.chatId!);
  const row = screen.getByTestId('composer-computer');
  expect(row).toHaveTextContent('Approve an app on this Mac’s screenStopneeds you');
  expect(row).toHaveAttribute('data-needs-you', 'true');

  await become(active, mockActivity.chatId!);
  expect(row).toHaveTextContent('Using NotesStopsee and control');
  expect(row).not.toHaveAttribute('data-needs-you');

  await become({ ...active, pressWaiting: true }, mockActivity.chatId!);
  expect(row).toHaveTextContent('Approve one press in Notes on this Mac’s screenStopneeds you');
  expect(row).toHaveAttribute('data-needs-you', 'true');
});

it('stays first while a request or the fold hides the other work', async () => {
  daemon.state = active;
  mockActivity.entries = [entry('a'), entry('b'), entry('c')];
  setGates({ entry: { requestId: 'req-1' }, from: null });
  renderStrip();
  await screen.findByRole('button', { name: 'Stop Computer Use' });
  expect(rowIds()).toEqual(['composer-computer', 'composer-activity-summary']);
});

it('stops it, and its own row then says so in place of a toast, until the person writes', async () => {
  const chatId = mockActivity.chatId!;
  daemon.state = active;
  daemon.stop.mockImplementation(async () => {
    daemon.state = { state: 'stopped', reason: 'person' };
  });
  renderStrip();
  fireEvent.click(await screen.findByTestId('composer-computer-stop'));
  await waitFor(() => expect(screen.getByTestId('composer-computer')).toHaveTextContent('You stopped Computer Use'));
  expect(daemon.stop).toHaveBeenCalledExactlyOnceWith(chatId);
  expect(mfToast.success).not.toHaveBeenCalled();

  act(() => emitUserSent([chatId]));
  expect(screen.queryByTestId('composer-computer')).toBeNull();
});

it('says that a Stop failed and offers it again', async () => {
  daemon.state = active;
  daemon.stop.mockRejectedValue(new Error('offline'));
  renderStrip();
  fireEvent.click(await screen.findByTestId('composer-computer-stop'));
  await waitFor(() => expect(mfToast.error).toHaveBeenCalled());
  expect(screen.getByTestId('composer-computer-stop')).toHaveTextContent('Stop');
});

it('keeps an ending that was read away when the chat is opened again, until the next app', async () => {
  const chatId = mockActivity.chatId!;
  daemon.state = { state: 'stopped', reason: 'appQuit' };
  const first = renderStrip();
  fireEvent.click(await screen.findByTestId('composer-computer-dismiss'));
  first.unmount();

  renderStrip();
  await become(daemon.state as ComputerState, chatId);
  expect(screen.queryByTestId('composer-computer')).toBeNull();
  await become(active, chatId);
  await become({ state: 'stopped', reason: 'appQuit' }, chatId);
  expect(screen.getByTestId('composer-computer')).toHaveTextContent('The app quit');
});

it('shows in a side chat, which has no other strip', async () => {
  daemon.state = active;
  render(
    <TooltipProvider>
      <ComputerStrip />
    </TooltipProvider>,
  );
  expect(await screen.findByTestId('composer-computer-stop')).toBeInTheDocument();
});
