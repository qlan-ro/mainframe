import { NotSentError, turnContextBytes } from '@qlan-ro/mainframe-client-core';
import { TURN_CONTEXT_MAX_BYTES } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';

const worker = vi.hoisted(() => ({ link: null as string | null | 'offline', asker: vi.fn() }));
vi.mock('../worker-projects', () => ({
  readChatOn: worker.asker,
  cloudProjectOf: async () => {
    if (worker.link === 'offline') throw new Error('offline');
    return worker.link;
  },
}));
vi.mock('../cloud/account', async () => {
  const { create } = await import('zustand');
  return { useCloudAccount: create(() => ({})) };
});

import { useToastStore } from '../../store/toast';
import { useCloudAccount, type Account } from '../cloud/account';
import { projectRules, turnContext } from '../project-rules';

const server = { id: 'north', label: 'North', host: 'https://north.example', pairedAt: 1 };
const chat = { id: 'c', projectId: 'local', noProject: false, temporary: false };
const cloud = { projects: vi.fn(), transport: vi.fn() };
const rules = (instructions: string, texts: string[] = []) => ({
  status: 200,
  body: { data: { instructions, revision: 1, entries: texts.map((text) => ({ text })) } },
});

function signIn() {
  const account = { transport: cloud.transport, signal: new AbortController().signal, api: cloud };
  useCloudAccount.setState({ account: account as unknown as Account, restoring: false });
}

beforeEach(() => {
  vi.clearAllMocks();
  worker.link = 'team';
  cloud.projects.mockResolvedValue([{ id: 'team', membershipId: 'm1' }]);
  cloud.transport.mockResolvedValue(rules('Use titles', ['Blue']));
  signIn();
});

it('follows the shared project a desktop linked this one to', async () => {
  expect(await turnContext(server, chat)).toEqual({ projectInstructions: 'Use titles', projectKnowledge: ['Blue'] });
  expect(cloud.transport).toHaveBeenCalledWith({ path: '/v1/projects/team/knowledge', method: 'GET' });
  cloud.transport.mockResolvedValue(rules(''));
  expect(await turnContext(server, chat)).toEqual({ projectInstructions: '' });
});

it('knows the project it was first shared from by its own id', async () => {
  worker.link = null;
  expect(await projectRules(server, 'team')).toMatchObject({ projectInstructions: 'Use titles' });
});

it.each<[string, () => void]>([
  ['the project is private', () => void (worker.link = null)],
  ['access has ended', () => cloud.projects.mockResolvedValue([])],
  ['nobody is signed in', () => useCloudAccount.setState({ account: null, restoring: false })],
  [
    'Cloud is out of reach and the project is private',
    () => {
      worker.link = null;
      cloud.projects.mockRejectedValue(new Error('offline'));
    },
  ],
])('carries nothing when %s', async (_, arrange) => {
  arrange();
  expect(await turnContext(server, chat)).toBeUndefined();
  expect(cloud.transport).not.toHaveBeenCalled();
});

it.each([{ temporary: true }, { noProject: true }, { automationRunId: 'run' }])(
  'carries nothing in a chat like %j',
  async (kind) => {
    expect(await turnContext(server, { ...chat, ...kind })).toBeUndefined();
    expect(cloud.projects).not.toHaveBeenCalled();
  },
);

it('follows the shared project of the session that asked a bot without a project', async () => {
  worker.asker.mockResolvedValue({ projectId: 'local', noProject: false });
  const answer = { ...chat, projectId: 'mainframe-no-project', noProject: true, askedByChatId: 'asker' };
  expect(await turnContext(server, answer)).toEqual({ projectInstructions: 'Use titles', projectKnowledge: ['Blue'] });
  expect(worker.asker).toHaveBeenCalledWith(server, 'asker');
  worker.asker.mockRejectedValue(new Error('offline'));
  await expect(turnContext(server, answer)).rejects.toThrow(NotSentError);
});

it.each<[string, () => void, string]>([
  [
    'Cloud can’t say who has access',
    () => cloud.projects.mockRejectedValue(new Error('offline')),
    'Wait for Mainframe Cloud to check project access, then try again.',
  ],
  [
    'the session is still being restored',
    () => useCloudAccount.setState({ account: null, restoring: true }),
    'Wait for Mainframe Cloud to check project access, then try again.',
  ],
  [
    'the rules can’t be read',
    () => cloud.transport.mockRejectedValue(new Error('offline')),
    'Couldn’t load the project instructions. Reconnect and try again.',
  ],
  [
    'the worker can’t say which project it is',
    () => void (worker.link = 'offline'),
    'Couldn’t read this project on its worker. Reconnect and try again.',
  ],
  [
    'the person signs out meanwhile',
    () =>
      cloud.projects.mockImplementation(async () => {
        useCloudAccount.setState({ account: null });
        return [];
      }),
    'Your Mainframe Cloud account changed. Nothing was sent. Try again.',
  ],
])('holds the message back when %s', async (_, arrange, sentence) => {
  arrange();
  const error = await turnContext(server, chat).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(NotSentError);
  expect((error as Error).message).toBe(sentence);
});

it('stays within the prompt’s limit and says once what is cut short', async () => {
  cloud.transport.mockResolvedValue(rules('word '.repeat(10_000)));
  const context = await turnContext(server, chat);
  expect(turnContextBytes(context!)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  expect(useToastStore.getState().message).toContain('only part of the project instructions');
  useToastStore.getState().hide();
  await turnContext(server, chat);
  expect(useToastStore.getState().message).toBeNull();
});
