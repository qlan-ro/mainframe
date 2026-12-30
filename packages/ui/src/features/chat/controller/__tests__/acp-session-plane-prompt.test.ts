/** The prompts the plane writes: what each carries to the daemon, and when it writes nothing. */
import { expect, it, vi } from 'vitest';
import {
  AttachmentsNotHonored,
  FileReferenceNotHonored,
  NotSentError,
  TurnContextTooLarge,
  type PromptExtensions,
} from '@qlan-ro/mainframe-client-core';
import { TURN_CONTEXT_MAX_BYTES, type PromptSendMeta, type TurnContext } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { ReferenceNotSent } from '../../file-reference/reference-not-sent';
import { attachedRig, planeRig } from './acp-plane-kit';
import { CHAT_ID, MAINFRAME_PROMPTS, flushMicrotasks } from './acp-test-kit';

const turnContext = vi.hoisted(() => ({ byChat: new Map<string, TurnContext>() }));
vi.mock('../../../projects/turn-context', () => ({
  getTurnContext: (chatId: string) => turnContext.byChat.get(chatId),
}));
const grant = vi.hoisted(() => ({ confirm: vi.fn(async (_id: string) => undefined) }));
vi.mock('../../../project-workers/workspace-access', () => ({ confirmWorkspaceGrant: grant.confirm }));

const PLAIN: PromptExtensions = { delivery: [], attachmentIds: false, turnContext: false, fileReference: false };
const EVERYTHING: PromptSendMeta = { attachmentIds: ['a1'], delivery: 'steer', readOnly: true };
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

const BRIEF = { name: 'brief.md', text: 'Lauch on 20 January.' };
const LOCAL = { id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null } as const;
const remote = (id: string) =>
  ({ id, kind: 'remote', label: 'Studio Server', baseUrl: 'https://w', token: 't' }) as const;
const revoked = () => Promise.reject(new Error('Your access to this project worker changed.'));
it.each([
  ['to a personal worker, never as a steer', remote('studio'), MAINFRAME_PROMPTS, undefined, undefined],
  ['to a project worker that still grants it', remote('workspace:w1'), MAINFRAME_PROMPTS, undefined, undefined],
  ['nowhere once the project worker grant ends', remote('workspace:w1'), MAINFRAME_PROMPTS, revoked, ReferenceNotSent],
  ['nowhere on This Mac', LOCAL, MAINFRAME_PROMPTS, undefined, ReferenceNotSent],
  [
    'nowhere on a worker that cannot take it',
    remote('studio'),
    { ...MAINFRAME_PROMPTS, fileReference: false },
    undefined,
    FileReferenceNotHonored,
  ],
] as const)('sends a referenced file %s', async (_name, worker, extensions, confirm, refused) => {
  setActiveDaemon(worker);
  grant.confirm.mockImplementation(confirm ?? (async () => undefined));
  const { client, plane } = planeRig();
  client.prompts.extensions = extensions;
  await plane.bindClient(client);

  const sent = plane.sendPrompt(
    'Where is the typo?',
    { delivery: 'steer', turnContext: { fileReference: BRIEF } },
    'k',
  );

  if (refused) {
    await expect(sent).rejects.toThrow(refused);
    expect(client.promptCalls).toEqual([]);
  } else {
    await sent;
    const [call] = client.promptCalls;
    expect(call?.request._meta?.['_mainframe.dev']).toEqual({ turnContext: { fileReference: BRIEF } });
  }
  expect(grant.confirm).toHaveBeenCalledTimes(worker.id.startsWith('workspace:') ? 1 : 0);
  grant.confirm.mockClear();
  setActiveDaemon(LOCAL);
});

/** An attached session whose connection dropped and waits for its next try. */
async function droppedRig() {
  const rig = await attachedRig();
  rig.client.holdReplay = false;
  rig.client.connected = false;
  return rig;
}

it('connects at once for a prompt and a Stop, resumes, and writes each once', async () => {
  const { client, plane } = await droppedRig();
  client.connectNow = vi.fn(async () => {
    client.connected = true;
    client.emitReconnect();
  });
  await plane.sendPrompt('text', {}, 'key-1');
  await plane.cancel();
  expect(client.connectNow).toHaveBeenCalledOnce();
  expect(client.promptCalls.map(({ text }) => text)).toEqual(['text']);
  expect(client.cancelCalls).toEqual([CHAT_ID]);
});

it('writes nothing, then or later, when the connection does not come in time', async () => {
  const { client, plane } = await droppedRig();
  await expect(plane.sendPrompt('text', {}, 'key-1')).rejects.toThrow(NotSentError);
  await expect(plane.cancel()).rejects.toThrow(NotSentError);
  client.connected = true;
  client.emitReconnect();
  await flushMicrotasks();
  expect(client.promptCalls).toEqual([]);
  expect(client.cancelCalls).toEqual([]);
});
