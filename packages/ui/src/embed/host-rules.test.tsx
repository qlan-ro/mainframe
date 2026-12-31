/** The phone's transcript page isn't signed in to Cloud. The app around it reads a shared project's rules for it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDirectory } from '@/features/projects/bot-listings';
import { getTurnContext, questionContext, setRulesSource } from '@/features/projects/turn-context';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { askHostForRules, receiveRules } from './host-rules';
import { installBridge } from './native-bridge';

const post = vi.fn();
const chat = { id: 'a', projectId: 'p', noProject: false, temporary: false };
const shared = { projectInstructions: '', projectKnowledge: ['Blue'] };

beforeEach(() => {
  post.mockReset();
  window.ReactNativeWebView = { postMessage: (json) => post(JSON.parse(json)) };
  setRulesSource(askHostForRules);
  // A coordinator's chat: the page must not say that no other worker has bots.
  const bots = [{ id: 'coordinator', name: 'Coordinator', coordinator: true, chatId: 'a' }];
  useDirectory.setState({ entries: new Map([['p', { data: { bots } as never, loading: false }]]) });
  const unused = () => ({}) as AcpChatController;
  installBridge({ init: unused, openChat: unused, rules: receiveRules });
});
afterEach(() => {
  vi.useRealTimers();
  delete window.ReactNativeWebView;
  delete window.mainframeTranscriptReceive;
});

async function answer(fields: object) {
  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  const asked = post.mock.lastCall![0];
  expect(asked).toMatchObject({ version: 1, type: 'project-rules', projectId: 'p' });
  await window.mainframeTranscriptReceive!({
    version: 1,
    requestId: 'r1',
    type: 'project-rules',
    id: asked.id,
    ...fields,
  });
  expect(post.mock.lastCall![0]).toEqual({ version: 1, type: 'result', requestId: 'r1', ok: true });
}

it.each([
  ['a message', () => getTurnContext('a', chat)],
  ['an approved proposal', () => questionContext({ workerId: getActiveDaemon().id, projectId: 'p' })],
])('gives %s the rules the phone read, empty instructions included', async (_, read) => {
  const context = read();
  await answer({ rules: shared });
  expect(await context).toEqual(shared);
});

it('holds a message back in the phone’s own words', async () => {
  const context = getTurnContext('a', chat);
  const refused = expect(context).rejects.toThrow('Your account changed.');
  await answer({ error: 'Your account changed.' });
  await refused;
});

it('holds a message back when the phone never answers', async () => {
  vi.useFakeTimers();
  const refused = expect(getTurnContext('a', chat)).rejects.toThrow('Couldn’t load the project instructions');
  await vi.advanceTimersByTimeAsync(30_000);
  await refused;
});
