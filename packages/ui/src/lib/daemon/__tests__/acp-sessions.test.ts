/** Desktop chat creation over `session/new`, and the cwd every `session/resume` names. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, NewSessionRequest } from '@qlan-ro/mainframe-types';
import type { AcpSessionClientPort } from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';

const client = vi.hoisted(() => ({
  ensureConnected: vi.fn(async () => undefined),
  newSession: vi.fn(async (_request: unknown) => ({ sessionId: 'seedlings' })),
  sessionCapabilities: { scratchRoot: '/data/scratch' } as { scratchRoot?: string } | null,
}));
vi.mock('../acp-clients', () => ({ getAcpFacadeClient: vi.fn(() => client) }));
vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));
vi.mock('@/lib/api/chats', () => ({ getChat: vi.fn(async (_port: number, id: string) => ({ id }) as Chat) }));

import { getProjects } from '@/lib/api/projects';
import { getChat } from '@/lib/api/chats';
import { resetProjectsStore } from '@/store/projects';
import { getAcpFacadeClient } from '../acp-clients';
import { createAcpSession, resolveChatCwd } from '../acp-sessions';

const PORT = 31415;
const GARDEN = { id: 'garden', name: 'garden', path: '/garden', createdAt: '', lastOpenedAt: '' };
const sent = () => client.newSession.mock.calls.map(([request]) => request as NewSessionRequest);
const port = () => client as unknown as AcpSessionClientPort;

beforeEach(() => {
  vi.clearAllMocks();
  resetProjectsStore();
  client.sessionCapabilities = { scratchRoot: '/data/scratch' };
  vi.mocked(getProjects).mockResolvedValue([GARDEN]);
});

it('creates a project chat at the project root on the adapter’s connection, then reads its record', async () => {
  const onSetup = vi.fn();
  const draft = { projectId: 'garden', model: 'gpt-5', permissionMode: 'plan' } as const;
  const chat = await createAcpSession(PORT, 'codex', draft, onSetup);

  expect(getAcpFacadeClient).toHaveBeenCalledWith('codex');
  expect(client.ensureConnected).toHaveBeenCalledBefore(client.newSession);
  expect(sent()).toEqual([
    {
      cwd: '/garden',
      mcpServers: [],
      _meta: { '_mainframe.dev': { projectId: 'garden', model: 'gpt-5', permissionMode: 'plan' } },
    },
  ]);
  expect(onSetup).toHaveBeenCalledExactlyOnceWith({ sessionId: 'seedlings' });
  expect(getChat).toHaveBeenCalledWith(PORT, 'seedlings');
  expect(chat).toEqual({ id: 'seedlings' });
});

it.each<[string, Parameters<typeof createAcpSession>[2], string]>([
  [
    'a worktree chat in the worktree, without listing projects',
    { projectId: 'garden', worktree: { path: '/wt/feat', branchName: 'feat' } },
    '/wt/feat',
  ],
  ['a scratch chat at the advertised scratch root', {}, '/data/scratch'],
])('creates %s', async (_name, draft, cwd) => {
  await createAcpSession(PORT, 'claude', draft);
  expect(sent().map((request) => request.cwd)).toEqual([cwd]);
  expect(getProjects).not.toHaveBeenCalled();
});

it('creates nothing for a project the daemon does not list', async () => {
  vi.mocked(getProjects).mockResolvedValue([]);
  await expect(createAcpSession(PORT, 'claude', { projectId: 'garden' })).rejects.toThrow(/Unknown project garden/);
  expect(client.newSession).not.toHaveBeenCalled();
});

it.each<[string, Partial<Chat>, string]>([
  ['a project chat: its project root, listed on demand', { projectId: 'garden' }, '/garden'],
  ['a worktree chat: its worktree', { projectId: 'garden', worktreePath: '/wt/feat' }, '/wt/feat'],
  [
    'a scratch chat: its own directory below the scratch root',
    { projectId: 'none', noProject: true },
    '/data/scratch/c1',
  ],
])('resumes %s', async (_name, chat, cwd) => {
  await expect(resolveChatCwd(PORT, { id: 'c1', noProject: false, ...chat } as Chat, port())).resolves.toBe(cwd);
});

it.each<[string, Chat | null, RegExp]>([
  ['before the chat record loaded', null, /has not loaded/],
  [
    'a scratch chat on a daemon that advertised no scratch root',
    { id: 'c1', noProject: true } as Chat,
    /no working directory/,
  ],
])('refuses to guess a cwd %s', async (_name, chat, message) => {
  client.sessionCapabilities = null;
  await expect(resolveChatCwd(PORT, chat, port())).rejects.toThrow(message);
});
