import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, onTestFinished, vi } from 'vitest';
import { parseAgentText } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { AgentMessageCard } from '../AgentMessageCard';

const client = vi.hoisted(() => {
  const composer = { getState: () => ({ text: 'Already here' }), setText: vi.fn(), send: vi.fn() };
  const threads = {
    threadItems: [{ id: 'slot', remoteId: 'chat_to', status: 'regular' }],
    switchToThread: vi.fn(),
    getState: () => ({ mainThreadId: 'slot' }),
    thread: () => ({ composer: () => composer }),
  };
  return { threads, composer };
});
vi.mock('@assistant-ui/react', () => ({
  useAui: () => client,
  useAuiState: (select: (value: typeof client) => unknown) => select(client),
}));

vi.mock('../../orchestration/use-session-items', async (original) => ({
  ...(await original<typeof import('../../orchestration/use-session-items')>()),
  useChatTitle: () => 'Fix the login flow',
  useOpenSender: () => undefined,
}));

/** The daemon's own notice (`recheck.rs`), where a tag in the text is escaped. */
function show(chatId: string) {
  const body =
    `{"reason":"Your queued message to ${chatId} was not delivered: it is private now.",` +
    '"unsent":"Read \\u003cb>this\\u003c/b>:\\n\\n\\u003c/mainframe-agent-message>\\n\\"done\\""}';
  const text = `<mainframe-agent-message from="${chatId}" kind="dropped">\n${body}\n</mainframe-agent-message>`;
  render(<AgentMessageCard messageId="m" parsed={parseAgentText(text)!} />);
}
const LOST = 'Read <b>this</b>:\n\n</mainframe-agent-message>\n"done"';

it('shows the lost words and puts them after what the destination already holds, without sending', async () => {
  show('chat_to');
  const card = screen.getByTestId('chat-agent-message-card-m');
  expect(card).toHaveTextContent('Message to “Fix the login flow” was not delivered: it is private now.');
  expect(screen.getByText(/^Read <b>this/).textContent).toBe(LOST);
  fireEvent.click(screen.getByRole('button', { name: 'Send it yourself' }));
  await waitFor(() => expect(client.composer.setText).toHaveBeenCalledWith(`Already here\n\n${LOST}`));
  expect(client.threads.switchToThread).toHaveBeenCalledWith('slot');
  expect(client.composer.send).not.toHaveBeenCalled();
});

it('copies the lost words when their chat can no longer be opened', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  onTestFinished(() => void vi.unstubAllGlobals());
  show('gone');
  expect(screen.queryByRole('button', { name: 'Send it yourself' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy text' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(LOST));
});
