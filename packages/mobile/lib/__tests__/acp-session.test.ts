/** Native ACP sessions: `session/new` for a draft's chat, and the state-only resume before its first prompt. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

const facade = vi.hoisted(() => {
  const calls: Array<[string, ...unknown[]]> = [];
  const behaviour = {
    resume: async (_args: unknown): Promise<unknown> => ({}),
  };
  class FakeAcpFacadeClient {
    readonly url: string;
    sessionCapabilities = null;
    constructor(deps: { url: () => string }) {
      this.url = deps.url();
    }
    async ensureConnected() {
      calls.push(['connect', this.url]);
    }
    async newSession(request: unknown) {
      calls.push(['session/new', request]);
      return { sessionId: 'seedlings' };
    }
    resume(args: unknown) {
      calls.push(['session/resume', args]);
      return behaviour.resume(args);
    }
    readonly prompts = {
      extensions: { delivery: [], attachmentIds: true, command: true },
      start: async (request: unknown) => {
        calls.push(['session/prompt', request]);
        return { messageId: 'm-1' };
      },
    };
    disconnect() {
      calls.push(['disconnect']);
    }
  }
  return { calls, behaviour, FakeAcpFacadeClient };
});
const projects = vi.hoisted(() => ({ listed: [] as Project[] }));

vi.mock('@qlan-ro/mainframe-client-core', async (original) => ({
  ...(await original<typeof import('@qlan-ro/mainframe-client-core')>()),
  AcpFacadeClient: facade.FakeAcpFacadeClient,
}));
vi.mock('../auth', () => ({
  getActiveBaseUrl: vi.fn(async () => 'https://s.example.com'),
  getToken: vi.fn(async () => 'tok'),
}));
vi.mock('../api', () => ({
  getChat: vi.fn(async (id: string) => ({ id, projectId: 'garden', adapterId: 'codex' })),
  getProjects: vi.fn(async () => [GARDEN]),
  uploadAttachments: vi.fn(async () => []),
  addMention: vi.fn(async () => undefined),
}));
vi.mock('../../store/projects', () => ({
  useProjectsStore: { getState: () => ({ projects: projects.listed }) },
}));

import { getChat, getProjects } from '../api';
import { createSession } from '../acp-session';
import { sendDraftPrompt } from '../send-draft-prompt';

const GARDEN = { id: 'garden', name: 'garden', path: '/garden', createdAt: '', lastOpenedAt: '' } as Project;
const active = () => {};
const methods = () => facade.calls.map(([method]) => method);

beforeEach(() => {
  facade.calls.length = 0;
  facade.behaviour.resume = async () => ({});
  projects.listed = [GARDEN];
  vi.clearAllMocks();
});

it('creates a draft’s chat at its project root on the adapter’s socket, then reads its record', async () => {
  const chat = await createSession('server-a', 'garden', 'codex', active);

  expect(facade.calls).toEqual([
    ['connect', 'wss://s.example.com/acp/codex?token=tok'],
    ['session/new', { cwd: '/garden', mcpServers: [], _meta: { '_mainframe.dev': { projectId: 'garden' } } }],
    ['disconnect'],
  ]);
  expect(getChat).toHaveBeenCalledWith('seedlings', active);
  expect(chat).toMatchObject({ id: 'seedlings' });
});

it('lists the projects when the draft’s project is not loaded yet', async () => {
  projects.listed = [];
  await createSession('server-a', 'garden', 'codex', active);
  expect(getProjects).toHaveBeenCalledOnce();
  expect(facade.calls[1]).toMatchObject(['session/new', { cwd: '/garden' }]);
});

it.each<[string, Partial<Chat>, string]>([
  ['its project root', {}, '/garden'],
  ['its worktree', { worktreePath: '/wt/feat' }, '/wt/feat'],
])('makes the chat active with a state-only resume in %s before the first prompt', async (_name, home, cwd) => {
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false, ...home } as Chat;
  await sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [], undefined, 'key-1');

  expect(methods()).toEqual(['connect', 'session/resume', 'session/prompt', 'disconnect']);
  expect(facade.calls[1]).toEqual(['session/resume', { sessionId: 'seedlings', cwd }]);
  expect(facade.calls[2]).toEqual([
    'session/prompt',
    { sessionId: 'seedlings', prompt: [{ type: 'text', text: 'Label the seedlings' }], idempotencyKey: 'key-1' },
  ]);
});

it('sends no prompt when the daemon refuses to make the chat active', async () => {
  facade.behaviour.resume = async () => {
    throw Object.assign(new Error('cwd does not match'), { code: -32602 });
  };
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false } as Chat;

  await expect(
    sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [], undefined, 'key-1'),
  ).rejects.toMatchObject({
    code: -32602,
  });
  expect(methods()).toEqual(['connect', 'session/resume', 'disconnect']);
});
