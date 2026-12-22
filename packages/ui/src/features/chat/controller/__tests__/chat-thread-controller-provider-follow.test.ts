/** A chat moved to another adapter streams and prompts on that adapter's facade connection, never the old one. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn(),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import type { Chat } from '@qlan-ro/mainframe-types';
import { getChat } from '../../../../lib/api/chats';
import { AcpChatController } from '../acp-chat-controller';
import {
  CHAT_ID,
  PORT,
  SESSION_CWD,
  makeChat,
  makeFakeAcpClient,
  makeFakeWs,
  makeMsg,
  type FakeAcpClient,
  type FakeWs,
} from './acp-test-kit';

const MOVED = makeChat({ adapterId: 'codex' });
const AFTER_M1 = { type: '_mainframe.dev/item', itemId: 'm1' };

type Move = (ctrl: AcpChatController, ws: FakeWs) => unknown;
type Rejoin = (ctrl: AcpChatController, old: FakeAcpClient) => void;

let stored: Chat;

beforeEach(() => {
  vi.clearAllMocks();
  stored = makeChat();
  vi.mocked(getChat).mockImplementation(async () => stored);
});

function rig(active = true) {
  const ws = makeFakeWs();
  const old = makeFakeAcpClient();
  const moved = makeFakeAcpClient();
  const clients: Record<string, FakeAcpClient> = { claude: old, codex: moved };
  const ctrl = new AcpChatController(
    CHAT_ID,
    PORT,
    ws.fakeClient,
    (profile) => clients[profile]!,
    async () => SESSION_CWD,
  );
  if (active) ctrl.setActive(true);
  return { ctrl, ws, old, moved };
}

/** One settled turn, so a later resume can start after it. */
const says = (client: FakeAcpClient, messageId: string) => {
  client.emitUpdate(CHAT_ID, {
    sessionUpdate: 'agent_message',
    messageId,
    content: [{ type: 'text', text: messageId }],
  });
  client.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
};

/** The daemon dropped the chat from this client's profile: it refuses every resume there with `-32002`. */
const dropped = (client: FakeAcpClient) => {
  client.resume = ({ sessionId, cwd, replayFrom }) => {
    client.resumeCalls.push({ sessionId, cursor: replayFrom, cwd });
    return Promise.reject({ code: -32002, message: 'Session not found', data: { sessionId } });
  };
};

/** Every promise chain the fakes start settles before a timer fires. */
const idle = () => new Promise((resolve) => setTimeout(resolve, 0));
const shown = (ctrl: AcpChatController) => ctrl.getState().messages.map(({ id }) => id);
const cursors = (client: FakeAcpClient) => client.resumeCalls.map(({ cursor }) => cursor);

/** Sends reach only the new profile, and the old one's frames no longer reach the thread. */
async function runsOnlyOnTheNewProfile(ctrl: AcpChatController, old: FakeAcpClient, moved: FakeAcpClient) {
  says(old, 'stale');
  says(moved, 'm2');
  expect(shown(ctrl)).toEqual(['m1', 'm2']);
  await ctrl.sendMessage(makeMsg('after the move'));
  expect(old.promptCalls).toEqual([]);
  expect(moved.promptCalls.map(({ text }) => text)).toEqual(['after the move']);
}

it.each<[string, Move]>([
  ['the switch made here', (ctrl) => ctrl.reconcileModelResponse(CHAT_ID, async () => MOVED)],
  [
    "the chat's side-band",
    (ctrl, ws) => {
      ctrl.subscribeLive();
      ws.pushEvent({ type: 'chat.updated', chat: MOVED });
    },
  ],
  ['the session list', (ctrl) => ctrl.observeChat(MOVED)],
])('follows a move heard from %s and resumes after the transcript it shows', async (_, move) => {
  const { ctrl, ws, old, moved } = rig();
  await ctrl.load();
  says(old, 'm1');
  stored = MOVED;

  await move(ctrl, ws);
  await idle();

  expect(old.detachCalls).toEqual([CHAT_ID]);
  expect(cursors(moved)).toEqual([AFTER_M1]);
  expect(ctrl.getState().loadState.type).toBe('ready');
  await runsOnlyOnTheNewProfile(ctrl, old, moved);
});

it('moves an off-screen chat without streaming it, then resumes on the new profile when shown again', async () => {
  const { ctrl, old, moved } = rig();
  await ctrl.load();
  says(old, 'm1');
  ctrl.setActive(false);
  stored = MOVED;

  ctrl.observeChat(MOVED);
  await idle();
  expect(moved.resumeCalls).toEqual([]);

  ctrl.setActive(true);
  await idle();
  expect(cursors(old)).toEqual([{ type: 'start' }]);
  expect(cursors(moved)).toEqual([AFTER_M1]);
  await runsOnlyOnTheNewProfile(ctrl, old, moved);
});

it.each<[string, Rejoin]>([
  [
    'shown again',
    (ctrl) => {
      ctrl.setActive(false);
      ctrl.setActive(true);
    },
  ],
  ['reconnected', (_ctrl, old) => old.emitReconnect()],
])('finds a move nobody heard once the old profile refuses the chat %s', async (_, rejoin) => {
  const { ctrl, old, moved } = rig();
  await ctrl.load();
  says(old, 'm1');
  stored = MOVED;
  dropped(old);

  rejoin(ctrl, old);
  await idle();

  expect(ctrl.getState().chatConfig?.adapterId).toBe('codex');
  expect(cursors(moved)).toEqual([AFTER_M1]);
  expect(ctrl.getState().loadState.type).toBe('ready');
  await runsOnlyOnTheNewProfile(ctrl, old, moved);
});

it('stays on its profile when a switch fails or a refusal finds the chat where it was', async () => {
  const { ctrl, old, moved } = rig();
  await ctrl.load();
  says(old, 'm1');

  await expect(
    ctrl.reconcileModelResponse(CHAT_ID, () => Promise.reject(new Error('adapter not installed'))),
  ).rejects.toThrow();
  dropped(old);
  old.emitReconnect();
  await idle();

  expect(vi.mocked(getChat)).toHaveBeenCalledTimes(2);
  expect(ctrl.getState().chatConfig?.adapterId).toBe('claude');
  expect(old.detachCalls).toEqual([]);
  expect(moved.resumeCalls).toEqual([]);
  expect(moved.ensureConnected).not.toHaveBeenCalled();
});
