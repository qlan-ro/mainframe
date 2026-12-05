import { describe, expect, it } from 'vitest';
import { activityMemberIdentity, buildActivityGroups } from '../build-activity-groups';
import { activityLabel } from '../activity-label';
import { activitySummary } from '../activity-summary';
import { hasActivityDetail } from '../activity-details';
import type { ActivityGroup, ActivityMember } from '../types';
import { context, tool } from './fixtures';

const none = new Set<string>();
function member(index: number, toolName = 'Read', overrides: Partial<ActivityMember> = {}): ActivityMember {
  return {
    key: `k${index}`,
    blockKey: `b${index}`,
    messageId: 'message',
    rootThreadId: 'chat',
    ancestors: [],
    part: tool({ toolCallId: `call-${index}`, toolName, args: { file_path: `/src/${index}.ts`, command: 'npm test' } }),
    ...overrides,
  };
}
const running = (index: number, toolName = 'Read') =>
  member(index, toolName, {
    part: tool({
      toolCallId: `call-${index}`,
      toolName,
      status: 'in_progress',
      result: undefined,
      args: { file_path: `/src/${index}.ts`, command: 'npm test' },
    }),
  });
const reasoning = (index: number, run = false): ActivityMember =>
  member(index, '', { part: { type: 'reasoning', text: 'Consider', running: run } });
const groups = (members: ActivityMember[], turnInProgress = false) =>
  buildActivityGroups(members, none, true, turnInProgress);

it('keeps mixed routine kinds and interleaved reasoning in one group', () => {
  const members = [
    member(0),
    reasoning(1),
    member(2, 'Edit'),
    member(3, 'Bash'),
    member(4, 'mcp__git__query'),
    member(5, 'WebSearch'),
  ];

  expect(groups(members)).toEqual([{ type: 'activity', members, active: false }]);
});

it.each(['ExitPlanMode', 'AskUserQuestion', 'Workflow', 'RunWorkflow', 'Task', 'UnknownDynamic'])(
  'keeps %s standalone and closes the group before it',
  (name) => {
    const entries = groups([running(0), member(1, name), running(2)], true);

    expect(entries.map((entry) => entry.type)).toEqual(['activity', 'standalone', 'activity']);
    expect(entries[0]).toMatchObject({ active: false });
    expect(entries[2]).toMatchObject({ active: true });
  },
);

it('keeps a stopped, unknown or approval-pending call outside the routine group', () => {
  const stopped = member(1, '', { part: tool({ status: 'cancelled', result: undefined }) });
  const unknown = member(1, '', { part: tool({ status: undefined, result: undefined }) });
  const pending = member(1, '', { part: tool({ toolCallId: 'wait' }) });
  for (const [blocked, set] of [
    [stopped, none],
    [unknown, none],
    [pending, new Set(['wait'])],
  ] as const) {
    expect(buildActivityGroups([member(0), blocked, member(2)], set).map((entry) => entry.type)).toEqual([
      'activity',
      'standalone',
      'activity',
    ]);
  }
});

it('keeps an ordinary failed call inside the group as a recovery', () => {
  const failed = member(1, 'Bash', {
    part: tool({ toolName: 'Bash', status: 'failed', result: { content: 'no', isError: true } }),
  });
  const members = [member(0), failed, member(2, 'Bash')];

  expect(groups(members)).toEqual([{ type: 'activity', members, active: false }]);
});

it('ends a group at prose, an image, an explicit boundary and a commentary phase', () => {
  const boundaries = [
    member(1, '', { part: { type: 'text', text: 'Next step', running: false } }),
    member(1, '', { part: { type: 'image' } }),
    member(1, 'Read', { boundary: true }),
    member(1, 'Read', { presentation: context({ phase: 'commentary' }) }),
  ];
  for (const boundary of boundaries)
    expect(groups([running(0), boundary])[0]).toMatchObject({ type: 'activity', active: false });
});

describe('across messages', () => {
  const turn = context({ state: 'running' });
  it('spans messages only with the same provider turn, provider and ancestry', () => {
    const a = member(0, 'Read', { presentation: turn });
    const b = member(2, 'Edit', { messageId: 'next', presentation: { ...turn } });
    expect(groups([a, b])).toHaveLength(1);
    for (const change of [
      { presentation: undefined },
      { presentation: { ...turn, turnId: 'other' } },
      { presentation: { ...turn, provider: 'claude' } },
      { presentation: { ...turn, parentToolUseId: 'child' } },
      { ancestors: ['child'] },
      { rootThreadId: 'side' },
    ])
      expect(groups([a, { ...b, ...change }])).toHaveLength(2);
    expect(groups([member(0), member(1, 'Read', { messageId: 'other' })])).toHaveLength(2);
  });

  it('joins completed work across a standalone subagent and keeps the subagent', () => {
    const presentation = context({ state: 'completed' });
    const read = member(0, 'Read', { presentation });
    const agent = member(1, 'Task', { presentation });
    const edit = member(2, 'Edit', { presentation });

    expect(groups([read, agent, edit])).toEqual([
      { type: 'activity', members: [read, edit], active: false },
      { type: 'standalone', member: agent },
    ]);
  });

  it.each([{ presentation: context({ turnId: 'other' }) }, { ancestors: ['child'] }, { boundary: true }])(
    'does not bridge a subagent with another scope or an explicit boundary: %j',
    (patch) => {
      const presentation = context({ state: 'completed' });
      const entries = groups([
        member(0, 'Read', { presentation }),
        member(1, 'Task', { presentation, ...patch }),
        member(2, 'Edit', { presentation }),
      ]);

      expect(entries.map((entry) => entry.type)).toEqual(['activity', 'standalone', 'activity']);
    },
  );
});

describe('which group is active', () => {
  it('is only the last open group, and only when something in it is running', () => {
    expect(groups([member(0)])[0]).toMatchObject({ active: false });
    expect(groups([running(0)])[0]).toMatchObject({ active: true });
    expect(buildActivityGroups([running(0)], none, false)[0]).toMatchObject({ active: false });
  });

  it('follows the provider state when it is supplied, else the running turn', () => {
    expect(groups([member(0, 'Read', { presentation: context({ state: 'running' }) })])[0]).toMatchObject({
      active: true,
    });
    expect(groups([member(0, 'Read', { presentation: context({ state: 'completed' }) })])[0]).toMatchObject({
      active: false,
    });
    // An older daemon sends no provider turn: the chat running a turn is all there is to go on.
    expect(groups([member(0)], true)[0]).toMatchObject({ active: true });
  });

  it('counts a running reasoning part', () => {
    expect(groups([member(0), reasoning(1, true)])[0]).toMatchObject({ active: true });
  });
});

describe('the header', () => {
  it('names the running child (the latest running call), not the earlier ones', () => {
    const group = groups([running(0), running(1, 'Bash')])[0] as ActivityGroup;

    expect(activityLabel(group, none).text).toBe('Running tests');
    expect(activityLabel(groups([member(0), running(1, 'Bash')])[0] as ActivityGroup, none).text).toBe('Running tests');
  });

  it('says Thinking between calls', () => {
    expect(
      activityLabel(
        groups([member(0, 'Read', { presentation: context({ state: 'running' }) })])[0] as ActivityGroup,
        none,
      ),
    ).toEqual({
      identity: 'thinking',
      text: 'Thinking',
    });
  });

  it('drops the verb of a generic command and keeps that of a recognised action', () => {
    const generic = running(0, 'Bash');
    const custom = {
      ...generic,
      part: tool({ toolName: 'Bash', status: 'in_progress', result: undefined, args: { command: 'node build.mjs' } }),
    };

    expect(activityLabel(groups([custom])[0] as ActivityGroup, none).text).toBe('node');
    expect(activityLabel(groups([running(0, 'Edit')])[0] as ActivityGroup, none).text).toBe('Editing /src/0.ts');
  });

  it('summarises a finished group by category, in a fixed order, without counts', () => {
    expect(
      activitySummary([
        member(0),
        member(1, 'Edit'),
        member(2, 'Bash'),
        member(3, 'Bash'),
        member(4, 'WebSearch'),
        member(5, 'mcp__git__log'),
      ]),
    ).toBe('Used git, edited a file, read files, ran commands, searched the web');
    expect(activitySummary([reasoning(0)])).toBe('Thought');
    expect(activitySummary([])).toBe('Worked');
  });
});

it('keeps a member identity through completing, changing kind or gaining neighbours, and tells chats apart', () => {
  const first = running(0);
  const before = activityMemberIdentity(first);

  expect(activityMemberIdentity(member(0, 'Edit'))).toBe(before);
  const grown = groups([member(0, 'Edit'), member(1)]);
  expect(activityMemberIdentity((grown[0] as ActivityGroup).members[0]!)).toBe(before);
  expect(activityMemberIdentity({ ...first, rootThreadId: 'side' })).not.toBe(before);
});

describe('what opening a group shows', () => {
  it('lists calls that have finished, never reasoning or an exploration still running', () => {
    expect(hasActivityDetail({ type: 'reasoning', text: '', running: false }, none)).toBe(false);
    expect(hasActivityDetail(tool(), none)).toBe(true);
    expect(hasActivityDetail(tool({ status: 'in_progress', result: undefined }), none)).toBe(false);
    expect(
      hasActivityDetail(
        tool({ toolName: 'Bash', args: { command: 'pnpm test' }, status: 'in_progress', result: undefined }),
        none,
      ),
    ).toBe(true);
  });
});
