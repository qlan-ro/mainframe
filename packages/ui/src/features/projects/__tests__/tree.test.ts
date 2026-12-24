import { expect, it, vi } from 'vitest';
import type { Project, ProjectBot } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { arrangeSessions } from '../../sessions/view-model/group-sessions';
import { chatRows, NO_PROJECT, projectTree, type LinkedTreeRow, type TreeInput } from '../project-tree';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const waiting = { displayStatus: 'waiting', hasPending: true };
const running = { displayStatus: 'working' };

/** `age` is in minutes. */
function session(id: string, projectId: string, age: number, flags: Record<string, unknown> = {}) {
  const custom = { projectId, updatedAt: NOW - age * 60_000, displayStatus: 'idle', ...flags };
  return { id, remoteId: id, title: id, custom } as unknown as SessionItem;
}
function linked(id: string, age: number, state: LinkedTreeRow['state'] = 'idle'): LinkedTreeRow {
  const updatedAt = NOW - age * 60_000;
  return { kind: 'linked', key: id, title: id, state, offline: false, updatedAt, person: 'Olivia', open: vi.fn() };
}
const bot = (id: string, chatId: string, coordinator = false) =>
  ({ id, name: id, chatId, coordinator, removedAt: null }) as ProjectBot;

const projects = ['site', 'app', 'docs'].map((id) => ({ id, name: id }) as Project);
const items = [
  session('site-home', 'site', 1),
  session('site-idle', 'site', 2),
  session('site-wait', 'site', 5, waiting),
  session('site-fork', 'site', 6, { parentChatId: 'site-pin' }),
  session('site-pin', 'site', 50, { pinned: true }),
  session('site-run', 'site', 60, running),
  session('app-old', 'app', 90),
  session('loose', 'scratch', 3, { noProject: true }),
  session('assistant', 'scratch', 1, { noProject: true }),
];
const bots = new Map([
  ['site', [bot('Coordinator', 'site-home', true)]],
  [NO_PROJECT, [bot('Assistant', 'assistant', true)]],
]);

function tree(prefs: Partial<TreeInput['prefs']> = {}, input: Partial<TreeInput> = {}, list = items) {
  return projectTree({
    projects,
    groups: arrangeSessions(list, 'recent', NOW, projects),
    bots,
    linked: new Map(),
    prefs: { folded: {}, pinnedProjects: [], hiddenProjects: [], activityInFolded: true, ...prefs },
    isUnread: () => false,
    isOffline: () => false,
    byTime: true,
    ...input,
  });
}
const lines = (groups: ReturnType<typeof tree>) =>
  groups.map((g) => [g.id, ...g.rows.map((r) => '  '.repeat(r.kind === 'session' ? r.depth : 0) + r.title)]);
const open = { folded: { site: false, app: false } };

it('lists every chat of an open project, pinned first with its forks, and leaves out the person’s own bot chats', () => {
  expect(lines(tree(open))).toEqual([
    ['site', 'site-pin', '  site-fork', 'site-idle', 'site-wait', 'site-run'],
    ['app', 'app-old'],
    ['docs'],
    [NO_PROJECT, 'loose'],
  ]);
});

it('folds a new project down to its pinned chats and the ones that need attention, in the same order', () => {
  expect(lines(tree())).toEqual([
    ['site', 'site-pin', 'site-wait', 'site-run'],
    ['app'],
    ['docs'],
    [NO_PROJECT, 'loose'],
  ]);
});

it('shows only the project’s name with activity off, and says what waits inside', () => {
  const [site] = tree({ activityInFolded: false });
  expect(site!.rows).toEqual([]);
  expect(site!.summary).toMatchObject({ state: 'needs-you', count: 1, first: { title: 'site-wait' } });
});

it('keeps a fork under its parent only while the parent is listed', () => {
  const list = [session('parent', 'site', 9), session('fork', 'site', 2, { parentChatId: 'parent', ...running })];
  expect(lines(tree({}, {}, list))[0]).toEqual(['site', 'fork']);
  expect(lines(tree(open, {}, list))[0]).toEqual(['site', 'parent', '  fork']);
});

it('has a No project group only while a chat needs it', () => {
  const list = items.filter((item) => item.id !== 'loose');
  expect(tree({}, {}, list).map((g) => g.id)).toEqual(['site', 'app', 'docs']);
  expect(lines(tree({ folded: { [NO_PROJECT]: true } })).pop()).toEqual([NO_PROJECT]);
});

it.each<[string, Partial<TreeInput['prefs']>, string[]]>([
  [
    'pinned projects first, in the order they were pinned',
    { pinnedProjects: ['docs', 'app', 'gone'] },
    ['docs', 'app', 'site', NO_PROJECT],
  ],
  ['No project where it was pinned', { pinnedProjects: [NO_PROJECT] }, [NO_PROJECT, 'site', 'app', 'docs']],
  ['no hidden project', { hiddenProjects: ['site'], pinnedProjects: ['site'] }, ['app', 'docs', NO_PROJECT]],
  ['only No project once all are hidden', { hiddenProjects: ['site', 'app', 'docs'] }, [NO_PROJECT]],
])('shows %s', (_case, prefs, ids) => {
  expect(tree(prefs).map((g) => g.id)).toEqual(ids);
});

it('names the open chat under a folded project that doesn’t list it', () => {
  expect(tree({}, { active: 'site-idle' })[0]!.current?.title).toBe('site-idle');
  expect(tree({}, { active: 'site-wait' })[0]!.current).toBeUndefined();
  expect(tree(open, { active: 'site-idle' })[0]!.current).toBeUndefined();
  expect(tree({}, { active: 'site-home' })[0]).toMatchObject({ open: true, current: undefined });
});

it('keeps an unread chat listed after it was opened from the folded project', () => {
  const isUnread = (item: SessionItem) => item.id === 'site-idle';
  expect(lines(tree({}, { isUnread }))[0]).toContain('site-idle');
  expect(lines(tree({}, { held: 'session:site-idle' }))[0]).toContain('site-idle');
});

it('greys an offline chat without counting it as waiting', () => {
  const isOffline = (item: SessionItem) => item.id === 'site-wait';
  expect(tree({}, { isOffline })[0]!.rows.find((r) => r.title === 'site-wait')!.offline).toBe(true);
  expect(tree({ activityInFolded: false }, { isOffline })[0]!.summary).toMatchObject({ state: 'running' });
});

it('says a project’s coordinator waits, and lists another bot by name only while it is busy', () => {
  const list = [session('home', 'site', 1, waiting), session('finch', 'site', 2, running), session('iris', 'site', 3)];
  const mine = new Map([['site', [bot('Coordinator', 'home', true), bot('Finch', 'finch'), bot('Iris', 'iris')]]]);
  const [site] = tree(open, { bots: mine }, list);
  expect(site!.rows.map((r) => r.title)).toEqual(['Finch']);
  expect(site!.summary).toMatchObject({ state: 'needs-you', first: { title: 'Coordinator' } });
});

it.each([
  ['a folded project', { projectId: 'app' }, {}, 'app'],
  ['a hidden project', { projectId: 'app' }, { hiddenProjects: ['app'] }, 'app'],
  ['no project', { projectId: null }, {}, NO_PROJECT],
])('lists a new session being written under %s', (_, draft, prefs, id) => {
  const groups = tree(prefs, { draft }, []);
  expect(groups.filter((group) => group.draft).map((group) => group.id)).toEqual([id]);
  expect(tree(prefs, {}, []).some((group) => group.draft)).toBe(false);
});

it('places a teammate’s chat by time, never between a chat and its forks', () => {
  const shared = new Map([['site', [linked('early', 4), linked('late', 70, 'needs-you')]]]);
  expect(lines(tree(open, { linked: shared }))[0]).toEqual([
    'site',
    'site-pin',
    '  site-fork',
    'site-idle',
    'early',
    'site-wait',
    'site-run',
    'late',
  ]);
  expect(chatRows(tree({}, { linked: shared })).map((r) => r.title)).toEqual(
    expect.arrayContaining(['late', 'site-wait']),
  );
});
