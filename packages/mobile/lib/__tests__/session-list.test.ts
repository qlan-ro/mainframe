import { expect, it } from 'vitest';
import type { StatusFilter } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { listedMobileSessions, mobileSessionGroups } from '../session-list';

const now = new Date(2026, 11, 7, 12).getTime();

function chat(id: string, extra: Partial<Chat> = {}): Chat {
  return {
    id,
    title: id,
    projectId: 'orchard',
    adapterId: 'claude',
    status: 'active',
    temporary: false,
    noProject: false,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
    ...extra,
  };
}

it('keeps desktop membership, grouping and fork order for a scoped mobile list', () => {
  const parent = chat('Orchard plan', { pinned: true, delegatedWaiting: true, unreadAt: '2026-12-07T12:00:00Z' });
  const archived = chat('Retired plan', { status: 'archived' });
  const chats = [
    parent,
    chat('Draft planting map', { parentChatId: parent.id, worktreePath: '/fictional/planting' }),
    chat('Nursery ledger', { projectId: 'nursery' }),
    chat('Scratch notes', { noProject: true, projectId: 'scratch', displayStatus: 'working' }),
    archived,
    chat('Review planting map', { parentChatId: parent.id, delegation: {} as Chat['delegation'] }),
    chat('Review retired plan', { parentChatId: archived.id, delegation: {} as Chat['delegation'] }),
    chat('Scheduled inventory', { automationRunId: 'run-1' }),
    chat('Side notes', { temporary: true, parentChatId: parent.id }),
  ];
  const listed = listedMobileSessions(chats);
  const groups = mobileSessionGroups(
    listed,
    [],
    {
      filterProjectIds: new Set(['orchard']),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    },
    'recent',
    { now },
  );
  expect(groups.map(({ label, rows }) => [label, rows.map(({ id }) => id)])).toEqual([
    ['Needs you', [parent.id]],
    ['Today', ['Draft planting map']],
    ['No project', ['Scratch notes']],
  ]);
  expect(groups[0]?.rows).toMatchObject([{ attention: true, unread: true, depth: 0 }]);
  expect(groups[2]?.rows[0]).toMatchObject({ working: true });
});

it('keeps new failures above pinned work until read and sends plans to the whole session', () => {
  const failed = { ...chat('Tests'), failedAt: '2026-12-07T12:00:00Z', unreadAt: '2026-12-07T12:00:00Z' };
  const plan = { ...chat('Plan', { displayStatus: 'waiting' }), waitingReason: 'plan' as const };
  const filters = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const list = (seen = new Map<string, string>()) =>
    mobileSessionGroups(listedMobileSessions([failed, plan], new Set(), seen), [], filters, 'recent', { now });
  expect(list()[0]).toMatchObject({
    label: 'Needs you',
    rows: [
      { id: 'Tests', failed: true },
      { id: 'Plan', reason: 'Plan', answerable: false },
    ],
  });
  expect(list(new Map([[failed.id, failed.failedAt]])).map((g) => g.rows.map((r) => r.id))).toEqual([
    ['Plan'],
    ['Tests'],
  ]);
});

it('says when a session at its limit continues, and asks for the person only when it waits', () => {
  const stopped = (id: string, waitsForYou: boolean) =>
    chat(id, {
      failedAt: '2026-12-07T12:00:00Z',
      unreadAt: '2026-12-07T12:00:00Z',
      stoppedBy: { by: 'limit', resetsAt: now + 3_600_000, waitsForYou },
    });
  const all = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const chats = listedMobileSessions([stopped('Goes on', false), stopped('Waits', true)], new Set(), new Map());
  const groups = mobileSessionGroups(chats, [], all, 'recent', { now });
  expect(groups.map(({ label, rows }) => [label, rows.map(({ id }) => id)])).toEqual([
    ['Needs you', ['Waits']],
    ['Today', ['Goes on']],
  ]);
  expect(groups[0]?.rows[0]).toMatchObject({ limit: 'Limit', failed: true });
  expect(groups[1]?.rows[0]).toMatchObject({
    limit: expect.stringMatching(/^Continues at 1/) as string,
    failed: false,
  });
});

it('marks a chat with a proposal or a suggested hand-off like one that asks for permission', () => {
  const chats = [chat('Home', { decisionWaiting: true }), chat('Asks', { displayStatus: 'waiting' }), chat('Quiet')];
  const all = {
    filterProjectIds: new Set<string>(),
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const rows = (statusFilter: StatusFilter) =>
    mobileSessionGroups(listedMobileSessions(chats), [], { ...all, statusFilter }, 'recent', { now }).flatMap((group) =>
      group.rows.map(({ id, attention }) => [id, attention]),
    );
  expect(Object.fromEntries(rows('all'))).toEqual({ Home: true, Asks: true, Quiet: false });
  expect(Object.fromEntries(rows('needs-you'))).toEqual({ Home: true, Asks: true });
});

it('leaves out the original of a finished move, and says where an unfinished or handed over chat is', () => {
  const chats = [
    chat('Moved', { moved: { to: 'worker:s', chatId: 'copy' } }),
    chat('Half way', { moved: { to: 'worker:s' } }),
    chat('Handed over', { moved: { to: 'member:m1' } }),
    chat('Gone from the project', { moved: { to: 'member:m2' } }),
  ];
  const everything = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const members = [{ membershipId: 'm1', name: 'Olivia' }] as CloudMember[];
  const groups = mobileSessionGroups(listedMobileSessions(chats), [], everything, 'recent', { members, now });
  expect(Object.fromEntries(groups.flatMap(({ rows }) => rows.map(({ id, time }) => [id, time])))).toEqual({
    'Half way': 'Moving',
    'Handed over': 'With Olivia',
    'Gone from the project': 'Handed off',
  });
});

it('names the project of a session whose title is used in another project too', () => {
  const chats = [
    chat('one', { title: 'Coordinator' }),
    chat('two', { title: 'Coordinator', projectId: 'nursery' }),
    chat('three', { title: 'Plan' }),
    chat('four', { title: 'Plan' }),
  ];
  const projects = [
    { id: 'orchard', name: 'Orchard' },
    { id: 'nursery', name: 'Nursery' },
  ] as Project[];
  const all = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const groups = mobileSessionGroups(listedMobileSessions(chats), projects, all, 'recent', { now });
  const named = groups.flatMap(({ rows }) => rows.map(({ id, project }) => [id, project]));
  expect(Object.fromEntries(named)).toEqual({ one: 'Orchard', two: 'Nursery', three: 'Orchard', four: 'Orchard' });
});

it('names a server left running without calling its session at work', () => {
  const task = { id: 'b-1', kind: 'bash' as const, description: 'Preview', startedAt: now };
  const server = { command: 'pnpm preview', port: 4173 };
  const chats = [
    chat('Answered', {
      displayStatus: 'idle',
      backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks: [{ ...task, server }] },
    }),
    chat('Builds', {
      displayStatus: 'working',
      backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks: [task] },
    }),
  ];
  const all = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const [group] = mobileSessionGroups(listedMobileSessions(chats), [], all, 'recent', { now });
  expect(group?.rows.map(({ id, working, stillRuns }) => [id, working, stillRuns])).toEqual([
    ['Answered', false, 'pnpm preview, port 4173'],
    ['Builds', true, undefined],
  ]);
});

it('names a bot with its project except in that project’s own group', () => {
  const chats = [
    chat('lead', { title: 'Coordinator' }),
    chat('qa', { title: 'Finch', projectId: 'nursery' }),
    chat('asks', { title: 'Nova', projectId: 'nursery', displayStatus: 'waiting' }),
    chat('mine', { title: 'Personal assistant', noProject: true, projectId: 'home' }),
    chat('plan', { title: 'Plan' }),
  ];
  const bot = (name: string, coordinator = true) => ({ name, coordinator });
  const bots = new Map([
    ['lead', bot('Coordinator')],
    ['qa', bot('Finch', false)],
    ['asks', bot('Nova')],
    ['mine', bot('Personal assistant')],
  ]);
  const projects = [
    { id: 'orchard', name: 'Orchard' },
    { id: 'nursery', name: 'Nursery' },
  ] as Project[];
  const filters = {
    filterProjectIds: new Set<string>(),
    statusFilter: 'all' as const,
    selectedTags: new Set<string>(),
    selectedSynthetic: new Set<never>(),
  };
  const names = (sort: 'recent' | 'project') =>
    Object.fromEntries(
      mobileSessionGroups(listedMobileSessions(chats), projects, filters, sort, { now, bots })
        .flatMap(({ rows }) => rows)
        .map(({ id, title, project }) => [id, [title, project]]),
    );
  const anywhere = {
    asks: ['Nursery / Nova', 'Coordinator'],
    mine: ['Personal assistant', 'No project'],
    plan: ['Plan', 'Orchard'],
  };
  expect(names('recent')).toEqual({
    ...anywhere,
    lead: ['Orchard / Coordinator', ''],
    qa: ['Nursery / Finch', 'Bot'],
  });
  expect(names('project')).toEqual({ ...anywhere, lead: ['Coordinator', ''], qa: ['Finch', 'Bot'] });
});
