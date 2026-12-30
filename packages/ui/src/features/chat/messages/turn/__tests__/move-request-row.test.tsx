/** An agent's request to hand its chat off: asked outside the work, answered once, and settled by the worker. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveRequest } from '@qlan-ro/mainframe-types';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { TurnFixture, assistant, failed, text, tool, user } from './fixtures';

const fake = vi.hoisted(() => ({ request: vi.fn(), run: vi.fn(), reason: undefined as string | undefined }));
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<typeof import('@/lib/api/http')>()),
  request: (...args: unknown[]) => fake.request(...args) as unknown,
}));
vi.mock('@/features/session-actions/use-hand-off-action', () => ({
  useHandOffAction: () => ({ run: fake.run, reason: fake.reason }),
}));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

const pending: MoveRequest = {
  id: 'req_1',
  chatId: 'chat-fixture',
  target: { kind: 'worker', name: 'Studio server' },
  reason: 'You are closing this laptop.',
  nextStep: 'Run the full test suite.',
  status: 'pending',
  createdAt: '2026-12-23T10:00:00.000Z',
  decidedAt: null,
};
let stored: MoveRequest;
let roots = 0;

beforeEach(() => {
  roots++;
  stored = pending;
  fake.reason = undefined;
  fake.request.mockImplementation(async (method: string, url: string) => {
    if (method === 'GET') return [{ ...pending, id: 'req_0', status: 'declined' }, stored];
    if (!url.endsWith('/api/chats/chat-fixture/move/requests/req_1/decline')) throw new Error(`No route ${url}`);
    stored = { ...stored, status: 'declined' };
    return stored;
  });
  useUiPrefs.setState({ finishedWork: 'fold' });
});
afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
  vi.clearAllMocks();
});

function transcript(over: object = {}, chat: object = {}) {
  const state = createChatThreadState('chat-fixture');
  const chatConfig = { id: 'chat-fixture', adapterId: 'claude', projectId: 'p1', ...chat };
  const extras = buildChatExtras({} as AcpChatController, 31415, { ...state, chatConfig } as typeof state);
  const part = tool({
    toolCallId: 'ask',
    toolName: 'mcp__mainframe__chat_move_propose',
    args: { to: pending.target, reason: pending.reason },
    result: JSON.stringify({ requestId: 'req_1', status: 'pending', note: 'Waiting for the user.' }),
    ...over,
  });
  const messages = [user('I have to go'), assistant([tool(), part, text('I stopped at a safe point.')])];
  return <TurnFixture rootId={`move-${roots}`} messages={messages} extras={extras} />;
}

it('asks in plain sight while the work is folded, and hands the suggestion to the dialog', async () => {
  render(transcript());
  expect(await screen.findByText('Continue this session on Studio server?')).toBeVisible();
  expect(screen.getByText('You are closing this laptop.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Hand off…' }));
  const { target, nextStep } = pending;
  expect(fake.run).toHaveBeenCalledWith({ requestId: 'req_1', target, nextStep });
});

it('settles to one line after Not now', async () => {
  render(transcript());
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  expect(await screen.findByText('not moved')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Hand off…' })).toBeNull();
  expect(stored.status).toBe('declined');
});

it.each([
  ['withdrawn', 'withdrawn by a new message'],
  ['accepted', 'handed off'],
] as const)('shows a %s request without its buttons', async (status, words) => {
  stored = { ...pending, status };
  render(transcript());
  expect(await screen.findByText(words)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
});

it('asks nothing any more once the chat was handed off without it', async () => {
  render(transcript({}, { moved: { to: 'member:m-olivia' } }));
  expect(await screen.findByText('handed off')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
});

it('lets the phone decline, and says where to hand off', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  render(transcript());
  expect(await screen.findByText('Continue this session on Studio server?')).toBeVisible();
  expect(screen.getByText('To hand it off, open this session in Mainframe on your computer.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Hand off…' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(await screen.findByText('not moved')).toBeVisible();
  expect(stored.status).toBe('declined');
});

it('asks nothing when the worker refused the request', async () => {
  render(transcript({ ...failed, result: 'Bot chats stay on their worker.' }));
  await waitFor(() => expect(screen.getByText(/Failed to suggest a hand-off/)).toBeVisible());
  expect(fake.request).not.toHaveBeenCalled();
});
