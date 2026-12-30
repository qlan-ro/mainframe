/** The skills, agents and commands the composer's pickers offer for the chat (or draft) on screen. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AgentConfig, CustomCommand, Project, Skill } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ getSkills: vi.fn() }));
vi.mock('@/lib/api/agents', () => ({ getAgents: vi.fn() }));
vi.mock('@/lib/api/commands', () => ({ getCommands: vi.fn() }));
let extras: object | undefined;
vi.mock('../../chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select(extras),
}));

import { setDraftConfig, useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { getAgents } from '@/lib/api/agents';
import { getCommands } from '@/lib/api/commands';
import { getProjects } from '@/lib/api/projects';
import { getSkills } from '@/lib/api/skills';
import { SkillsProvider, useChatAgents, useChatSkills } from '../use-chat-skills';
import { bumpSkillsRevalidation } from '../use-skills-revalidation';

const PORT = 1234;
const SKILL = { name: 'my-skill' } as Skill;
const AGENT = { name: 'design-conformance' } as AgentConfig;
const COMMAND = { name: 'launch' } as CustomCommand;
const project = (id: string) => ({ id, path: `/${id}` }) as Project;
const chatOf = (projectId: string) => ({
  port: PORT,
  state: { chatId: 'c1', chatConfig: { adapterId: 'claude', projectId } },
});

const warn = vi.spyOn(console, 'warn');

async function mount() {
  const view = renderHook(() => ({ ...useChatSkills(), viaHook: useChatAgents() }), { wrapper: SkillsProvider });
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view;
}

beforeEach(() => {
  warn.mockReset().mockImplementation(() => {});
  useDraftConfigStore.setState({ drafts: new Map() });
  extras = chatOf('p1');
  vi.mocked(getProjects)
    .mockReset()
    .mockResolvedValue([project('p1'), project('p2')]);
  vi.mocked(getSkills).mockReset().mockResolvedValue([SKILL]);
  vi.mocked(getAgents).mockReset().mockResolvedValue([AGENT]);
  vi.mocked(getCommands).mockReset().mockResolvedValue([COMMAND]);
});

it.each([
  ['a chat', () => chatOf('p1')],
  [
    'a draft the daemon does not know yet',
    () => {
      setDraftConfig('__LOCALID_9', { projectId: 'p1', adapterId: 'claude' });
      return { port: PORT, state: { chatId: '__LOCALID_9', chatConfig: undefined } };
    },
  ],
])('loads the project’s skills and agents for %s once, and again after a revalidation', async (_name, arrange) => {
  extras = arrange();
  const { result, rerender } = await mount();
  expect(result.current).toMatchObject({ skills: [SKILL], agents: [AGENT], viaHook: [AGENT], commands: [COMMAND] });
  rerender();
  expect(getSkills).toHaveBeenCalledExactlyOnceWith(PORT, 'claude', '/p1');
  expect(getAgents).toHaveBeenCalledExactlyOnceWith(PORT, 'claude', '/p1');

  act(() => bumpSkillsRevalidation());
  await waitFor(() => expect(getSkills).toHaveBeenCalledTimes(2));
  expect(getSkills).toHaveBeenLastCalledWith(PORT, 'claude', '/p1');
});

const fail = (call: typeof getProjects | typeof getSkills | typeof getAgents) =>
  vi.mocked(call as typeof getProjects).mockRejectedValue(new Error('offline'));
it.each<[name: string, arrange: () => void, loaded: object, warnings: string[]]>([
  [
    'the project list fails',
    () => fail(getProjects),
    { skills: [], agents: [] },
    ['[skills] failed to resolve the project path'],
  ],
  ['skills fail', () => fail(getSkills), { skills: [], agents: [AGENT] }, ['[skills] failed to load skills']],
  ['agents fail', () => fail(getAgents), { skills: [SKILL], agents: [] }, ['[skills] failed to load agents']],
  [
    'both fail',
    () => [fail(getSkills), fail(getAgents)],
    { skills: [], agents: [] },
    ['[skills] failed to load skills', '[skills] failed to load agents'],
  ],
])('keeps what did load when %s, and recovers on a revalidation', async (_name, arrange, loaded, warnings) => {
  arrange();
  const { result } = await mount();
  expect(result.current).toMatchObject(loaded);
  expect(warn.mock.calls.map(([message]) => message)).toEqual(warnings);

  vi.mocked(getProjects).mockResolvedValue([project('p1')]);
  vi.mocked(getSkills).mockResolvedValue([SKILL]);
  vi.mocked(getAgents).mockResolvedValue([AGENT]);
  act(() => bumpSkillsRevalidation());
  await waitFor(() => expect(result.current).toMatchObject({ skills: [SKILL], agents: [AGENT], loading: false }));
});

it('fetches nothing outside a chat runtime, nor lists for a project the daemon does not know', async () => {
  const empty = { skills: [], agents: [], loading: false };
  extras = undefined;
  expect((await mount()).result.current).toMatchObject(empty);
  expect(getProjects).not.toHaveBeenCalled();

  extras = chatOf('gone');
  expect((await mount()).result.current).toMatchObject(empty);
  expect(getProjects).toHaveBeenCalled();
  expect(getSkills).not.toHaveBeenCalled();
  expect(getAgents).not.toHaveBeenCalled();
});

it('clears the old project’s lists while the new one’s are in flight', async () => {
  const { result, rerender } = await mount();
  expect(result.current.skills).toEqual([SKILL]);

  const next = { name: 'p2-skill' } as Skill;
  let settle!: (skills: Skill[]) => void;
  vi.mocked(getSkills).mockReturnValue(new Promise((resolve) => (settle = resolve)));
  vi.mocked(getAgents).mockReturnValue(new Promise(() => {}));
  extras = chatOf('p2');
  rerender();
  expect(result.current).toMatchObject({ skills: [], agents: [], loading: true });

  await waitFor(() => expect(getSkills).toHaveBeenLastCalledWith(PORT, 'claude', '/p2'));
  await act(async () => settle([next]));
  expect(result.current.skills).toEqual([next]);
});

it.each([
  ['loaded', () => {}, false],
  ['still loading', () => void vi.mocked(getSkills).mockReturnValue(new Promise(() => {})), true],
])('offers nothing of a project left for No project, its lists %s', async (_name, arrange, loading) => {
  arrange();
  const draft = { port: PORT, state: { chatId: '__LOCALID_9', chatConfig: undefined } };
  setDraftConfig('__LOCALID_9', { projectId: 'p1', adapterId: 'claude' });
  extras = draft;
  const { result } = renderHook(useChatSkills, { wrapper: SkillsProvider });
  await waitFor(() => expect(result.current).toMatchObject({ agents: [AGENT], loading }));
  act(() => setDraftConfig('__LOCALID_9', { projectId: null, adapterId: 'claude' }));
  expect(result.current).toMatchObject({ skills: [], agents: [], loading: false });
});
