/** The prompts the plane writes: what each carries to the daemon, and when it writes nothing. */
import { expect, it, vi } from 'vitest';
import {
  AttachmentsNotHonored,
  NotSentError,
  TurnContextTooLarge,
  type PromptExtensions,
} from '@qlan-ro/mainframe-client-core';
import { TURN_CONTEXT_MAX_BYTES, type PromptSendMeta, type TurnContext } from '@qlan-ro/mainframe-types';
import { planeRig } from './acp-plane-kit';
import { CHAT_ID, MAINFRAME_PROMPTS } from './acp-test-kit';

const turnContext = vi.hoisted(() => ({ byChat: new Map<string, TurnContext>() }));
vi.mock('../../../projects/turn-context', () => ({
  getTurnContext: (chatId: string) => turnContext.byChat.get(chatId),
}));

const PLAIN: PromptExtensions = { delivery: [], attachmentIds: false, turnContext: false };
const EVERYTHING: PromptSendMeta = { attachmentIds: ['a1'], delivery: 'steer' };
it.each<[string, PromptExtensions, PromptSendMeta, object]>([
  [
    'all of it, a Steer as steer_only, to a Mainframe daemon',
    MAINFRAME_PROMPTS,
    EVERYTHING,
    { ...EVERYTHING, delivery: 'steer_only' },
  ],
  [
    'a Steer as steer where steer_only is not offered',
    { ...PLAIN, delivery: ['hold', 'steer'] },
    { delivery: 'steer' },
    { delivery: 'steer' },
  ],
  ['text alone to a plain peer', PLAIN, { delivery: 'steer' }, {}],
])('writes a prompt under its key with %s', async (_name, extensions, meta, sent) => {
  const { client, plane } = planeRig();
  client.prompts.extensions = extensions;
  await plane.bindClient(client);

  const submission = await plane.sendPrompt('text', meta, 'key-1');

  expect(submission.key).toBe('key-1');
  expect(client.promptCalls.map(({ request }) => request)).toEqual([
    {
      sessionId: CHAT_ID,
      prompt: [{ type: 'text', text: 'text' }],
      idempotencyKey: 'key-1',
      ...(Object.keys(sent).length > 0 && { _meta: { '_mainframe.dev': sent } }),
    },
  ]);
});

it('writes nothing, and says so, with no client or attachments a peer cannot take', async () => {
  const { client, plane } = planeRig();
  await expect(plane.sendPrompt('text', {}, 'key-1')).rejects.toThrow(NotSentError);

  client.prompts.extensions = PLAIN;
  await plane.bindClient(client);
  await expect(plane.sendPrompt('text', { attachmentIds: ['a1'] }, 'key-2')).rejects.toThrow(AttachmentsNotHonored);
  expect(client.promptCalls).toEqual([]);
});

const PRIVATE: TurnContext = {
  globalMemory: 'Prefers metric units.',
  projectKnowledge: ['Use navy for launch buttons.'],
  projectInstructions: 'Use British English.',
};
it.each<[string, PromptExtensions, object]>([
  ['carries the chat’s private context to a daemon that takes it', MAINFRAME_PROMPTS, { turnContext: PRIVATE }],
  ['sends the turn without it to a daemon that does not', { ...MAINFRAME_PROMPTS, turnContext: false }, {}],
])('%s', async (_name, extensions, sent) => {
  turnContext.byChat.set(CHAT_ID, PRIVATE);
  const { client, plane } = planeRig();
  client.prompts.extensions = extensions;
  await plane.bindClient(client);

  await plane.sendPrompt('text', {}, 'key-1');
  turnContext.byChat.clear();

  const [call] = client.promptCalls;
  expect(call?.request._meta?.['_mainframe.dev']).toEqual(Object.keys(sent).length ? sent : undefined);
});

it('writes nothing when the private context is over the limit', async () => {
  turnContext.byChat.set(CHAT_ID, { projectKnowledge: ['é'.repeat(TURN_CONTEXT_MAX_BYTES / 2 + 1)] });
  const { client, plane } = planeRig();
  client.prompts.extensions = MAINFRAME_PROMPTS;
  await plane.bindClient(client);

  await expect(plane.sendPrompt('text', {}, 'key-1')).rejects.toThrow(TurnContextTooLarge);
  turnContext.byChat.clear();
  expect(client.promptCalls).toEqual([]);
});
