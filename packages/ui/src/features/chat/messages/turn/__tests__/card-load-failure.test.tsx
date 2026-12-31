/** A card whose code doesn't load, as after an update removed the old files or without a connection. */
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { TurnFixture, assistant, prompt, stamps, text, tool } from './fixtures';

const loads = vi.hoisted(() => ({ failed: vi.fn() }));
const missing = vi.hoisted(() => () => {
  loads.failed();
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('@/features/assistant-automations/AutomationCard', missing);
vi.mock('@/features/session-moves/MoveRequestCard', missing);
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<object>()),
  request: async () => [{ id: 'req_1', chatId: 'chat-fixture', target: { kind: 'worker' }, status: 'pending' }],
}));

afterEach(() => void vi.restoreAllMocks());

it.each([
  ['automation_propose', { action: 'create', name: 'Check the open PRs' }, { proposalId: 'p', status: 'pending' }],
  ['chat_move_propose', { to: { kind: 'worker' } }, { requestId: 'req_1', status: 'pending', note: '' }],
])('keeps the message when the card of %s doesn’t load', async (name, args, result) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  loads.failed.mockClear();
  const state = { ...createChatThreadState('chat-fixture'), chatConfig: { id: 'chat-fixture' } as never };
  const part = tool({ toolCallId: 'ask', toolName: `mcp__mainframe__${name}`, args, result: JSON.stringify(result) });
  const finished = { stamps: stamps('q', ['work', 'answer'], { facts: { end: 'finished' } }) };
  render(
    <TurnFixture
      rootId={name}
      messages={[prompt('Set it up', 'q'), assistant([part, text('Here it is.')], 'a', finished)]}
      extras={buildChatExtras({} as AcpChatController, 1, state)}
    />,
  );
  await waitFor(() => expect(loads.failed).toHaveBeenCalled());
  await waitFor(() => expect(console.error).toHaveBeenCalled());
  expect(screen.getByText('Here it is.')).toBeVisible();
  expect(warn, 'the message itself never failed').not.toHaveBeenCalled();
});
