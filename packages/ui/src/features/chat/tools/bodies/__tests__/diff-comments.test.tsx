/** Comments on a change in the transcript that are not in the message yet. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { saveRestartDrafts } from '@/features/chat/runtime/restart-drafts';
import { SessionListRouter } from '@/features/sessions/ws/session-list-router';
import type { DaemonWsClient } from '@/lib/daemon/ws-client';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { TranscriptScopeProvider } from '../../../messages/turn/transcript-scope';
import { DiffBody } from '../DiffBody';

vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (read: (state: object) => unknown) => read({ threadListItem: { id: '__LOCALID_1' } }),
}));
vi.mock('@/lib/api/chats', () => ({ chatExists: async () => false }));
vi.mock('../../chat-tool-context', () => ({ useOpenFile: () => ({}) }));

const HUNKS = [{ oldStart: 1, newStart: 1, oldLines: 1, newLines: 2, lines: ['-old', '+one', '+two'] }];
const show = ({ chatId = 'chat-1', call = 'call-1' } = {}) =>
  render(
    <TranscriptScopeProvider value={{ rootThreadId: '', chatId, ancestors: [], pendingToolIds: new Set() }}>
      <DiffBody id={call} hunks={HUNKS} path="a.ts" testId="diff" />
    </TranscriptScopeProvider>,
  );
const line = (name: string) => screen.getByRole('button', { name: `Comment on ${name}` });
const field = () => screen.getByRole('textbox');
const inMessage = () => useDraftContent.getState().byThread.__LOCALID_1 ?? [];
function write(name: string, text: string) {
  fireEvent.click(line(name));
  fireEvent.change(field(), { target: { value: text } });
}

beforeEach(() => {
  forgetWorkers(() => true);
  useWorkerSessions.setState({
    workers: {
      [getActiveDaemon().id]: {
        online: true,
        items: [{ id: 'chat-1', title: 'Changes', custom: { temporary: false } } as never],
        projects: [],
        unread: [],
        bots: {},
      },
    },
  });
  useDraftContent.setState({ byThread: {} });
});

it('keeps an unfinished comment under its line while another line is commented on', () => {
  show();
  write('added line 1', 'Why one?');
  write('added line 2', 'And two?');
  expect(field()).toHaveValue('And two?');
  expect(screen.getByText('Not in your message')).toBeVisible();

  fireEvent.click(line('added line 1'));
  expect(field()).toHaveValue('Why one?');
  fireEvent.click(screen.getByRole('button', { name: 'Add to message' }));
  expect(line('added line 1')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(inMessage()).toMatchObject([{ note: 'Why one?' }, { note: 'And two?' }]);
  expect(screen.queryByText('Not in your message')).toBeNull();
  fireEvent.click(line('added line 1'));
  expect(field()).toHaveValue('');
});

it('keeps it when Escape closes it and when the change leaves the screen, for that change and session only', () => {
  const first = show();
  write('removed line 1', 'Keep this');
  expect(() => saveRestartDrafts()).toThrow(/unfinished diff comments/);
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(line('removed line 1')).toHaveFocus();
  first.unmount();

  for (const elsewhere of [{ call: 'call-2' }, { chatId: 'chat-2' }]) {
    const other = show(elsewhere);
    expect(screen.queryByText('Keep this')).toBeNull();
    other.unmount();
  }

  show();
  fireEvent.click(screen.getByRole('button', { name: 'Keep this' }));
  expect(field()).toHaveValue('Keep this');
});

it('names the other session and worker that have an unfinished diff comment', () => {
  const { id, label } = getActiveDaemon();
  useWorkerSessions.setState({
    workers: {
      [id]: {
        online: true,
        items: [{ id: 'chat-2', title: 'Review icons', custom: { temporary: false } } as never],
        projects: [],
        unread: [],
        bots: {},
      },
    },
  });
  const other = show({ chatId: 'chat-2' });
  write('added line 1', 'Still thinking');
  other.unmount();
  show();
  expect(() => saveRestartDrafts()).toThrow(/Review icons/);
  expect(() => saveRestartDrafts()).toThrow(new RegExp(label, 'i'));
});

const ended = () => {
  let send: (event: DaemonEvent) => void = () => {};
  const ws = { onEvent: (listener: typeof send) => ((send = listener), () => {}) } as unknown as DaemonWsClient;
  new SessionListRouter(ws, { onChatsNamed() {}, onMarkUnread() {}, onChatUpdated() {} });
  send({ type: 'chat.ended', chatId: 'chat-1' } as DaemonEvent);
};
it.each([
  ['it is removed', () => fireEvent.click(screen.getByRole('button', { name: 'Remove' }))],
  ['its session is deleted', ended],
  ['its worker is removed or you sign out', () => forgetWorkers(() => true)],
])('drops it once %s', async (_, end) => {
  const first = show();
  write('added line 2', 'Never mind');
  await act(async () => (end as () => void)());
  first.unmount();
  show();
  expect(screen.queryByText('Never mind')).toBeNull();
  fireEvent.click(line('added line 2'));
  expect(field()).toHaveValue('');
});
