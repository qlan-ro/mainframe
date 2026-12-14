/** The prompts the plane writes: what each carries to the daemon, and when it writes nothing. */
import { expect, it } from 'vitest';
import { AttachmentsNotHonored, NotSentError, type PromptExtensions } from '@qlan-ro/mainframe-client-core';
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import { planeRig } from './acp-plane-kit';
import { CHAT_ID, MAINFRAME_PROMPTS } from './acp-test-kit';

const PLAIN: PromptExtensions = { delivery: [], attachmentIds: false, command: false };
const EVERYTHING: PromptSendMeta = {
  attachmentIds: ['a1'],
  command: { name: 'review', source: 'mainframe' },
  delivery: 'steer',
};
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
  ['text alone to a plain peer', PLAIN, { command: EVERYTHING.command, delivery: 'steer' }, {}],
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
