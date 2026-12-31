import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('../../lib/api', () => ({
  getCommands: vi.fn().mockResolvedValue([]),
  getSkills: vi.fn().mockResolvedValue([]),
  getAgents: vi.fn().mockResolvedValue([]),
  searchFiles: vi.fn(),
  resolveSessionTranscripts: vi.fn(),
}));

import { getAgents, getCommands, getSkills, resolveSessionTranscripts, searchFiles } from '../../lib/api';
import { useBots } from '../../lib/bot-names';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { clearSessionCommands, setSessionCommands } from '../../store/session-commands';
import { useContextPicker, type PickerItem } from '../useContextPicker';

function chat(id: string, title: string, extra: Record<string, unknown> = {}): Chat {
  return {
    id,
    title,
    projectId: 'p1',
    adapterId: 'claude',
    updatedAt: '2026-10-20T12:00:00Z',
    claudeSessionId: `sess-${id}`,
    ...extra,
  } as unknown as Chat;
}

function setup(text: string) {
  return renderHook(
    ({ text }) =>
      useContextPicker({ text, chatId: 'current', projectId: 'p1', projectPath: '/repo', adapterId: 'claude' }),
    { initialProps: { text } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAgents).mockResolvedValue([]);
  vi.mocked(searchFiles).mockResolvedValue([]);
  clearSessionCommands();
  useChatsStore.setState({
    chats: [
      chat('current', 'This chat'),
      chat('a', 'Fix login bug'),
      chat('task', 'Fix login task', {
        parentChatId: 'current',
        delegation: { taskId: 't', role: 'review', status: 'running' },
      }),
      chat('never', 'Fix login never ran', { claudeSessionId: undefined }),
      chat('arch', 'Fix login archived', { status: 'archived' }),
    ],
  });
});

it('reads a list that failed again when the picker opens the next time', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const reviewer = { id: 'r', name: 'reviewer', scope: 'project' } as unknown as Awaited<
    ReturnType<typeof getAgents>
  >[0];
  vi.mocked(getAgents).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([reviewer]);
  const { result, rerender } = setup('');
  await waitFor(() => expect(console.warn).toHaveBeenCalled());
  rerender({ text: '@rev' });
  await waitFor(() => expect(result.current.items.map(({ name }) => name)).toContain('reviewer'));
});

describe('quoted file mentions', () => {
  it('inserts @"path" when the path contains whitespace', async () => {
    vi.mocked(searchFiles).mockResolvedValue([{ name: 'a b.ts', path: 'my dir/a b.ts', type: 'file' }]);
    const { result } = setup('read @a');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'file')).toBe(true));

    const file = result.current.items.find((i) => i.type === 'file') as PickerItem;
    expect(result.current.selectItem(file)).toBe('read @"my dir/a b.ts" ');
  });

  it('keeps a plain path unquoted', async () => {
    vi.mocked(searchFiles).mockResolvedValue([{ name: 'app.ts', path: 'src/app.ts', type: 'file' }]);
    const { result } = setup('@ap');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'file')).toBe(true));

    expect(result.current.selectItem(result.current.items.find((i) => i.type === 'file')!)).toBe('@src/app.ts ');
  });

  it('searches with the text inside an open quote', async () => {
    setup('see @"my dir/a b');
    await waitFor(() => expect(searchFiles).toHaveBeenCalledWith('p1', 'my dir/a b', 20, 'current'));
  });
});

describe('slash commands', () => {
  const restSkill = {
    id: 'claude:review',
    adapterId: 'claude',
    name: 'review',
    displayName: 'Review PRs',
    description: 'From the skills list',
    scope: 'project',
    filePath: '/repo/.claude/skills/review/SKILL.md',
    content: '',
  };
  const listed = [
    { name: 'launch-config', description: 'Generate launch.json', origin: { source: 'mainframe' } },
    { name: 'compact', description: 'Compact context', origin: { source: 'provider', adapterId: 'claude' } },
    { name: 'review', description: 'Listed', origin: { source: 'skill', adapterId: 'claude', scope: 'project' } },
    { name: 'fmt', description: 'Format', origin: { source: 'skill', adapterId: 'claude', displayName: 'Fmt' } },
  ];
  const offered = (items: PickerItem[]) => items.map((i) => [i.type, i.name, 'source' in i ? i.source : '']);

  beforeEach(() => {
    vi.mocked(getCommands).mockResolvedValue([{ name: 'rest-only', description: 'REST', source: 'mainframe' }]);
    vi.mocked(getSkills).mockResolvedValue([restSkill] as never);
  });

  it('offers the session list once the open chat has one, keeping the richer skill record', async () => {
    const { result } = setup('/');
    await waitFor(() => expect(getSkills).toHaveBeenCalled());
    act(() => setSessionCommands('current', listed));

    await waitFor(() =>
      expect(offered(result.current.items)).toEqual([
        ['command', 'launch-config', 'mainframe'],
        ['command', 'compact', 'claude'],
        ['skill', 'review', 'claude'],
        ['skill', 'fmt', 'claude'],
      ]),
    );
    expect(result.current.items).toContainEqual(expect.objectContaining({ name: 'review', displayName: 'Review PRs' }));
    expect(result.current.selectItem(result.current.items[3]!)).toBe('/fmt ');
  });

  it.each<[string, () => void]>([
    ['only another chat has a session list', () => setSessionCommands('other', listed)],
    ['the open chat’s session left the page’s connection', () => setSessionCommands('current', null)],
  ])('keeps the project lists while %s', async (_case, hold) => {
    hold();
    const { result } = setup('/');
    await waitFor(() =>
      expect(offered(result.current.items)).toEqual([
        ['command', 'rest-only', 'mainframe'],
        ['skill', 'review', 'claude'],
      ]),
    );
  });

  it('offers nothing when the open chat’s session lists no commands', async () => {
    setSessionCommands('current', []);
    const { result } = setup('/');
    await waitFor(() => expect(getSkills).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.items).toEqual([]);
  });
});

describe('chat mentions', () => {
  it('offers only other, listed, started chats whose transcript resolved', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([{ chatId: 'a', state: 'resolved', path: '/t/a.jsonl' }]);
    const { result } = setup('@fix');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'chat')).toBe(true));

    expect(resolveSessionTranscripts).toHaveBeenCalledWith(['a']);
    const chats = result.current.items.filter((i) => i.type === 'chat');
    expect(chats).toEqual([
      {
        type: 'chat',
        name: 'Fix login bug',
        title: 'Fix login bug',
        chatId: 'a',
        path: '/t/a.jsonl',
        description: 'Session · Claude',
      },
    ]);
  });

  it('names a bot with its project, finds it by either and mentions it by both', async () => {
    useBots.setState({ bots: new Map([['a', { name: 'Coordinator', coordinator: true }]]) });
    useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Northwind' } as Project] });
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([{ chatId: 'a', state: 'resolved', path: '/t/a.jsonl' }]);
    const { result } = setup('ask @north');
    await waitFor(() =>
      expect(result.current.items).toMatchObject([{ type: 'chat', title: 'Northwind / Coordinator' }]),
    );
    const draft = result.current.selectItem(result.current.items[0]!);
    expect(result.current.expandSessionReferences(draft.trim())).toContain('ask @session[Northwind Coordinator]');
    useBots.setState({ bots: new Map() });
    useProjectsStore.setState({ projects: [] });
  });

  it('offers an orphaned task when its transcript resolves', async () => {
    const orphan = chat('orphan', 'Fix login review', {
      parentChatId: 'missing',
      delegation: { taskId: 'review', role: 'review', status: 'completed' },
    });
    useChatsStore.setState({ chats: [...useChatsStore.getState().chats, orphan] });
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([
      { chatId: 'orphan', state: 'resolved', path: '/t/review.jsonl' },
    ]);
    const { result } = setup('@fix');
    await waitFor(() => expect(result.current.items).toContainEqual(expect.objectContaining({ chatId: 'orphan' })));
  });

  it('hides a chat whose transcript is unavailable', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([
      { chatId: 'a', state: 'unavailable', reason: 'transcript-missing' },
    ]);
    const { result } = setup('@fix');
    await waitFor(() => expect(resolveSessionTranscripts).toHaveBeenCalled());

    expect(result.current.items.filter((i) => i.type === 'chat')).toEqual([]);
  });

  it('degrades silently, and stops asking, on a daemon without the resolve route', async () => {
    vi.mocked(resolveSessionTranscripts).mockRejectedValue(new Error('HTTP 404'));
    const { result, rerender } = setup('@fix');
    await waitFor(() => expect(resolveSessionTranscripts).toHaveBeenCalledTimes(1));

    rerender({ text: '@fix l' });
    expect(result.current.items.filter((i) => i.type === 'chat')).toEqual([]);
    expect(resolveSessionTranscripts).toHaveBeenCalledTimes(1);
  });

  it('inserts the label and expands to the wire form with a reference line at send', async () => {
    vi.mocked(resolveSessionTranscripts).mockResolvedValue([{ chatId: 'a', state: 'resolved', path: '/t/a.jsonl' }]);
    const { result } = setup('compare with @fix');
    await waitFor(() => expect(result.current.items.some((i) => i.type === 'chat')).toBe(true));

    const draft = result.current.selectItem(result.current.items.find((i) => i.type === 'chat')!);
    expect(draft).toBe('compare with @Fix login bug ');
    const wire = 'Referenced session @session[Fix login bug]: /t/a.jsonl\n\ncompare with @session[Fix login bug]';
    expect(result.current.expandSessionReferences(draft.trim())).toBe(wire);
    const drop = result.current.markReferences();
    expect(result.current.expandSessionReferences(draft.trim())).toBe(wire);
    drop();
    expect(result.current.expandSessionReferences('@Fix login bug/main.rs')).toBe('@Fix login bug/main.rs');
  });

  it('leaves text without chat mentions untouched', () => {
    const { result } = setup('hello');
    expect(result.current.expandSessionReferences('hello @src/a.ts')).toBe('hello @src/a.ts');
  });

  it('does not offer chats on a slash trigger', async () => {
    const { result } = setup('/fix');
    await act(async () => {});
    expect(resolveSessionTranscripts).not.toHaveBeenCalled();
    expect(result.current.filterMode).toBe('skills');
  });
});
