/** Native ACP sessions: `session/new` for a draft's chat, and the state-only resume before its first prompt. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

const facade = vi.hoisted(() => {
  const calls: Array<[string, ...unknown[]]> = [];
  const behaviour = {
    resume: async (_args: unknown): Promise<unknown> => ({}),
    set: async (_configId: string, _value: unknown): Promise<unknown> => [],
    prompt: async (): Promise<unknown> => ({ messageId: 'm-1' }),
  };
  class FakeAcpFacadeClient {
    readonly url: string;
    sessionCapabilities = { scratchRoot: '/data/scratch' };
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
    setConfigOption(sessionId: string, configId: string, value: unknown) {
      calls.push(['session/set_config_option', sessionId, configId, value]);
      return behaviour.set(configId, value);
    }
    readonly prompts = {
      extensions: { delivery: [], attachmentIds: true, turnContext: true },
      start: async (request: unknown) => {
        calls.push(['session/prompt', request]);
        return behaviour.prompt();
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
const context = vi.hoisted(() => ({ read: vi.fn(async (): Promise<object | undefined> => undefined) }));
vi.mock('../project-rules', () => ({ turnContext: context.read }));
vi.mock('../api', () => ({
  getChat: vi.fn(async (id: string) => ({ id, projectId: 'garden', adapterId: 'codex' })),
  getProjects: vi.fn(async () => [GARDEN]),
  uploadAttachments: vi.fn(async () => []),
  addMention: vi.fn(async () => undefined),
}));
vi.mock('../../store/projects', () => ({
  useProjectsStore: { getState: () => ({ projects: projects.listed }) },
}));
vi.mock('../../store/servers', () => ({
  useServersStore: { getState: () => ({ activeId: 'server-a' }) },
  getActiveServerEpoch: () => 1,
  activeServer: () => ({ id: 'server-a' }),
}));

import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { getChat, getProjects, uploadAttachments } from '../api';
import { createSession } from '../acp-session';
import { sendDraftPrompt } from '../send-draft-prompt';
import { UnconfirmedSend } from '../unconfirmed-send';
import { applyChatSettings, setChatOption } from '../acp-session-config';
import { draftConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { persistDraftConfig } from '../../components/chat/composer/config-api';
import { useAdaptersStore } from '../../store/adapters';

const GARDEN = { id: 'garden', name: 'garden', path: '/garden', createdAt: '', lastOpenedAt: '' } as Project;
const active = () => {};
const methods = () => facade.calls.map(([method]) => method);

beforeEach(() => {
  facade.calls.length = 0;
  facade.behaviour.resume = async () => ({});
  facade.behaviour.set = async () => [];
  facade.behaviour.prompt = async () => ({ messageId: 'm-1' });
  projects.listed = [GARDEN];
  vi.clearAllMocks();
});

const SUBMISSION = { key: 'key-1', onUploaded: () => {} };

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
  [
    'the scratch directory its record names, shared with its parent as a side chat',
    { noProject: true, temporary: true, parentChatId: 'nursery', scratchPath: '/data/scratch/nursery' },
    '/data/scratch/nursery',
  ],
])('makes the chat active with a state-only resume in %s before the first prompt', async (_name, home, cwd) => {
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false, ...home } as Chat;
  await sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [], SUBMISSION);

  expect(methods()).toEqual(['connect', 'session/resume', 'session/prompt', 'disconnect']);
  expect(facade.calls[1]).toEqual(['session/resume', { sessionId: 'seedlings', cwd }]);
  expect(facade.calls[2]).toEqual([
    'session/prompt',
    { sessionId: 'seedlings', prompt: [{ type: 'text', text: 'Label the seedlings' }], idempotencyKey: 'key-1' },
  ]);
});

it('sends the first message with the project’s shared rules, and not without them', async () => {
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false } as Chat;
  const send = () => sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [], SUBMISSION);
  context.read.mockRejectedValueOnce(new Error('Couldn’t load the project instructions.'));
  await expect(send()).rejects.toThrow('Couldn’t load the project instructions.');
  expect(methods()).not.toContain('session/prompt');
  const turnContext = { projectInstructions: 'Use titles' };
  context.read.mockResolvedValueOnce(turnContext);
  await send();
  expect(context.read).toHaveBeenLastCalledWith({ id: 'server-a' }, chat);
  const [, prompt] = facade.calls.find(([method]) => method === 'session/prompt')!;
  expect(prompt).toMatchObject({ _meta: { '_mainframe.dev': { turnContext } } });
});

it('sends no prompt when the daemon refuses to make the chat active', async () => {
  facade.behaviour.resume = async () => {
    throw Object.assign(new Error('cwd does not match'), { code: -32602 });
  };
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false } as Chat;

  await expect(sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [], SUBMISSION)).rejects.toMatchObject({
    code: -32602,
  });
  expect(methods()).toEqual(['connect', 'session/resume', 'disconnect']);
});

it('retries a first message whose reply was lost as the same prompt, with the files it uploaded', async () => {
  vi.mocked(uploadAttachments).mockResolvedValueOnce([{ id: 'att-1' }] as Awaited<
    ReturnType<typeof uploadAttachments>
  >);
  facade.behaviour.prompt = async () => {
    throw new PromptConnectionLost();
  };
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false } as Chat;
  const image = { uri: 'file:///row.png', name: 'row.png', mediaType: 'image/png', base64: 'AAAA' };
  let attachmentIds: string[] | undefined;
  const submission = () => ({ key: 'key-1', attachmentIds, onUploaded: (ids: string[]) => (attachmentIds = ids) });
  const send = () => sendDraftPrompt('server-a', active, chat, 'Label the seedlings', [image], submission());

  await expect(send()).rejects.toBeInstanceOf(UnconfirmedSend);
  facade.behaviour.prompt = async () => ({ messageId: 'm-1' });
  await send();

  const [lost, retried] = facade.calls.filter(([method]) => method === 'session/prompt');
  expect(retried).toEqual(lost);
  expect(lost?.[1]).toMatchObject({
    idempotencyKey: 'key-1',
    _meta: { '_mainframe.dev': { attachmentIds: ['att-1'] } },
  });
  expect(uploadAttachments).toHaveBeenCalledOnce();
});

describe('settings', () => {
  const chat = { id: 'seedlings', projectId: 'garden', adapterId: 'codex', noProject: false } as Chat;
  const listed = [
    {
      configId: 'model',
      name: 'Model',
      type: 'select',
      currentValue: 'default',
      options: [{ value: 'default', name: 'Default' }],
    },
    {
      configId: 'effort',
      name: 'Effort',
      type: 'select',
      currentValue: 'low',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
    { configId: 'plan', name: 'Plan', type: 'boolean', currentValue: false },
  ];

  it('seeds a new chat with only the draft values that differ, on one state-only connection', async () => {
    facade.behaviour.resume = async () => ({ configOptions: listed });
    facade.behaviour.set = async () => listed;
    const draft = { adapterId: 'codex', model: 'default', effort: 'high', fast: true, planMode: true } as const;
    await applyChatSettings(chat, draftConfigValues(draft), active);

    expect(facade.calls.slice(1)).toEqual([
      ['session/resume', { sessionId: 'seedlings', cwd: '/garden' }],
      ['session/set_config_option', 'seedlings', 'effort', 'high'],
      ['session/set_config_option', 'seedlings', 'plan', true],
      ['disconnect'],
    ]);
  });

  it('seeds the effort the sheet shows when the picked model lacks the chosen one', async () => {
    const swift = { id: 'swift', label: 'Swift', supportedEfforts: ['low' as const, 'high' as const] };
    useAdaptersStore.setState({ adapters: [{ id: 'codex', name: 'Codex', models: [swift] }] });
    const running = listed.map((option) =>
      option.configId === 'model' ? { ...option, currentValue: 'swift' } : option,
    );
    facade.behaviour.resume = async () => ({ configOptions: running });
    facade.behaviour.set = async () => running;
    await persistDraftConfig(chat, { adapterId: 'codex', model: 'swift', effort: 'xhigh' }, active);

    expect(facade.calls.filter(([method]) => method === 'session/set_config_option')).toEqual([
      ['session/set_config_option', 'seedlings', 'effort', 'high'],
    ]);
  });

  it('opens no connection for a draft that chose nothing', async () => {
    await applyChatSettings(chat, draftConfigValues({ effort: null }), active);
    expect(facade.calls).toEqual([]);
  });

  it('passes a refused change on with its code and still closes the connection', async () => {
    facade.behaviour.set = async () => {
      throw Object.assign(new Error('Model unavailable'), { code: -32602 });
    };
    await expect(setChatOption(chat, 'model', 'fixture-deep')).rejects.toMatchObject({ code: -32602 });
    expect(methods()).toEqual(['connect', 'session/resume', 'session/set_config_option', 'disconnect']);
  });
});
