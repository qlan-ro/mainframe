/**
 * Delegated tasks' requests surface in their parent (G5). Two zones can show
 * the same task: the parent's, and that of a task which delegated further.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

let mockChatId: string | null;
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ threadListItem: { remoteId: mockChatId } }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('../../orchestration/use-session-items', () => ({ useSessionItems: () => mockItems }));
let mockItems: SessionItem[];
const release = vi.fn();
const holdActive = vi.fn(() => release);
const replyToPermission = vi.fn().mockResolvedValue(undefined);
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({
  useChatController: (chatId: string) => ({ chatId, holdActive, replyToPermission }),
}));
let mockPermissions: Record<string, Record<string, { requestId: string; askedAt: number }>>;
vi.mock('../../runtime/use-chat-thread-runtime', () => ({
  useControllerState: ({ chatId }: { chatId: string }) => ({
    interactions: { permissions: mockPermissions[chatId] ?? {} },
    chatConfig: { permissionMode: 'default' },
  }),
}));

import { DelegatedGateSessions } from '../delegated-gate-sessions';
import { DelegatedGateProbes } from '../DelegatedGateProbes';
import { useDelegatedGates } from '../delegated-gates-store';

const session = (id: string, title: string, custom: object) =>
  ({
    id,
    title,
    status: 'regular',
    custom: { adapterId: 'claude', updatedAt: 1, ...custom },
  }) as unknown as SessionItem;
const task = (taskId: string, id: string, parentChatId: string, status = 'waiting') =>
  session(id, `Title ${taskId}`, { parentChatId, delegation: { taskId, role: 'general', status } });
const gates = () => Object.values(useDelegatedGates.getState().byTask);

beforeEach(() => {
  vi.clearAllMocks();
  useDelegatedGates.setState({ byTask: {} });
  mockChatId = 'parent';
  mockItems = [task('t1', 'child', 'parent')];
  mockPermissions = { child: { r1: { requestId: 'r1', askedAt: 1 } } };
});

it('holds a waiting task and reports its requests to the parent, until it stops waiting', () => {
  mockItems = [task('t1', 'child', 'parent'), task('t2', 'idle', 'parent', 'running')];
  const { rerender } = render(<DelegatedGateProbes />);

  expect(holdActive).toHaveBeenCalledTimes(1);
  expect(gates()).toMatchObject([
    { parentChatId: 'parent', chatId: 'child', taskId: 't1', topTaskId: 't1', title: 'Title t1' },
  ]);

  mockItems = [];
  rerender(<DelegatedGateProbes key="again" />);

  expect(gates()).toEqual([]);
  expect(release).toHaveBeenCalledTimes(1);
});

it('answers a delegated gate from an embed with no remote thread item', async () => {
  mockChatId = null;
  render(
    <DelegatedGateSessions.Provider value={{ chatId: 'parent', items: mockItems }}>
      <DelegatedGateProbes />
    </DelegatedGateSessions.Provider>,
  );

  expect(gates()).toMatchObject([{ parentChatId: 'parent', chatId: 'child' }]);
  await gates()[0]!.reply({ requestId: 'r1' } as never, 'allow-once');
  expect(replyToPermission).toHaveBeenCalledExactlyOnceWith({ requestId: 'r1' }, 'allow-once');
});

it('surfaces a task’s own task in both their zones, and closing one zone leaves the other’s gate', () => {
  mockItems = [task('t1', 'child', 'parent'), task('t2', 'grandchild', 'child')];
  mockPermissions = { grandchild: { r2: { requestId: 'r2', askedAt: 1 } } };
  render(<DelegatedGateProbes />);
  const gate = {
    parentChatId: 'parent',
    chatId: 'grandchild',
    taskId: 't2',
    title: 'Title t2',
    topTaskId: 't1',
    parentTitle: 'Title t1',
  };
  expect(gates()).toMatchObject([gate]);

  mockChatId = 'child';
  const childZone = render(<DelegatedGateProbes />);
  expect(gates()).toMatchObject([gate, { parentChatId: 'child', taskId: 't2', topTaskId: 't2' }]);

  childZone.unmount();

  expect(gates()).toMatchObject([gate]);
});

it('surfaces what a bot asks, and what a task of the bot asks, in the chat that asked the bot', () => {
  const bot = session('answer', 'Finch consult', { askedByChatId: 'parent', hasPending: true });
  mockItems = [bot, task('t2', 'grandchild', 'answer')];
  const asks = { r1: { requestId: 'r1', askedAt: 1 } };
  mockPermissions = { answer: asks, grandchild: asks };
  render(<DelegatedGateProbes />);
  expect(gates()).toMatchObject([
    { parentChatId: 'parent', chatId: 'answer', title: 'Finch', bot: true },
    { parentChatId: 'parent', chatId: 'grandchild', parentTitle: 'Finch' },
  ]);
});
