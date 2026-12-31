import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { auiState, entry, setSessions, type FakeEntry } from './fixtures';

const f = vi.hoisted(() => ({
  cancel: vi.fn<(port: number, chatId: string, entryId: string) => Promise<void>>(),
  warning: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({ useAuiState: (sel: (s: typeof auiState) => unknown) => sel(auiState) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/lib/api/chats', () => ({ cancelAgentOutboxEntry: f.cancel }));
vi.mock('@/lib/toast', () => ({ mfToast: { warning: f.warning } }));

import type { Project } from '@qlan-ro/mainframe-types';
import { useDirectory } from '@/features/projects/bot-listings';
import { useProjectsStore } from '@/store/projects';
import { AgentOutboxChip } from '../AgentOutboxChip';

const MESSAGE = { entryId: 'ob7', fromChatId: 'boss', preview: 'Please also run the linter' };
function show(agentOutbox: object[] | undefined, others: FakeEntry[] = []) {
  setSessions(entry('target', { agentOutbox: agentOutbox as never }), others);
  render(
    <TooltipProvider>
      <AgentOutboxChip />
    </TooltipProvider>,
  );
}
beforeEach(() => vi.resetAllMocks());

it.each<[string, object[] | undefined]>([
  ['a chat no one wrote to', undefined],
  ['no message', []],
  ['a task result', [{ ...MESSAGE, systemOriginated: true }]],
  ['a task result on its way', [{ ...MESSAGE, systemOriginated: true, delivery: 'delivering' }]],
  ['a stalled task result', [{ ...MESSAGE, systemOriginated: true, delivery: 'stalled' }]],
])('shows nothing for %s', (_what, outbox) => {
  show(outbox);
  expect(screen.queryByTestId('chat-composer-agent-outbox-chip')).toBeNull();
});

// A reload leaves the local draft item beside the canonical one, which has the title.
const draft = { ...entry('boss', {}, 'New chat'), id: '__LOCALID_a' };
it.each([
  ['the listed chat', [draft, entry('boss', {}, 'Release prep')], '"Release prep"'],
  ['its draft until the chat is listed', [draft], '"New chat"'],
  ['another session, when it is not loaded', [], '"another session"'],
])('names the sender after %s', (_name, others, name) => {
  show([MESSAGE], others);
  const chip = screen.getByTestId('chat-composer-agent-outbox-chip');
  expect(chip).toHaveTextContent(`1 message from ${name} after this turn`);
  expect(chip).toHaveTextContent(MESSAGE.preview);
});

it('names a coordinator that wrote with its project', () => {
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'Northwind' } as Project] });
  const bots = [{ id: 'b', name: 'Coordinator', coordinator: true, chatId: 'boss' }];
  useDirectory.setState({ entries: new Map([['p', { loading: false, data: { bots } as never }]]) });
  show([MESSAGE], [entry('boss', {}, 'Coordinator')]);
  expect(screen.getByTestId('chat-composer-agent-outbox-chip')).toHaveTextContent(
    'from "Northwind / Coordinator" after',
  );
  useDirectory.setState({ entries: new Map() });
});

it('cancels one held message through the daemon, and says so when it already went out', async () => {
  show([MESSAGE, { ...MESSAGE, entryId: 'ob8' }]);
  f.cancel.mockResolvedValueOnce().mockRejectedValueOnce(new Error('404'));
  await userEvent.click(screen.getByTestId('chat-composer-agent-outbox-cancel-ob7'));
  expect(f.cancel.mock.calls).toEqual([[31415, 'target', 'ob7']]);
  expect(f.warning).not.toHaveBeenCalled();
  await userEvent.click(screen.getByTestId('chat-composer-agent-outbox-cancel-ob8'));
  expect(f.warning).toHaveBeenCalledWith('That message was already sent');
});
