import { expect, it, onTestFinished } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Account } from '@/features/cloud/account';
import { useKnownCloud, type KnownCloud, type KnownMember } from '@/features/cloud/known';
import { bindLocalProject } from '@/features/cloud/workspace';
import { useDirectory } from '@/features/projects/bot-listings';
import { CHAT, changesOptions, renderStrip, state } from './bottom-strip-fixture';

const WORKTREE = { worktreePath: '/repo/.worktrees/q' };
const RECORDED = { ...WORKTREE, branchName: 'feat/quota', baseBranch: 'release/stable' };
const CHANGED = { files: [{ path: 'a.ts' }], totalAdditions: 1, totalDeletions: 0, pending: false, error: false };

const DOT = ['·', 'aria-hidden'];
const LOCAL = ['Your folder', 'Runs in your folder, repo. Move to a worktree'];
const MOVABLE = ['Worktree', 'Runs in a worktree, q. Worktree options'];
const FIXED = ['Worktree', 'Runs in a worktree, q'];
const TEMPORARY = [
  'Temporary · deleted when closed',
  'Temporary, deleted when closed. Fixed when the session was created',
  'aria-disabled',
];
const branch = (label: string) => [label, `Branch ${label}. Manage branches`];
const QUOTA = branch('feat/quota');
const CHANGES = ['Review 1 file+1−0', 'Review 1 file'];
const INPUTS = ['+2', 'Also uses: /w/briefs, /w/art (missing on this worker)'];

/** Each part of the strip, left to right: what it shows, its accessible name, what it is marked as. */
const parts = () =>
  [...(screen.queryByTestId('composer-bottom-strip')?.children ?? [])].map((part) =>
    [
      part.textContent,
      part.getAttribute('aria-label'),
      ...['aria-hidden', 'aria-disabled'].filter((mark) => part.getAttribute(mark) === 'true'),
    ].filter((text) => text != null),
  );

const chat = (over: Partial<typeof CHAT> = {}) => ({ mockChat: { ...CHAT, ...over } });
/** Before the session's own record loads: what the session list knows. */
const listed = (over: object = {}) => ({
  mockChat: null,
  mockListed: { projectId: 'p1', temporary: false, noProject: false, ...WORKTREE, ...over },
});

it.each<[string, Partial<typeof state>, string[][], Parameters<typeof renderStrip>[0]?]>([
  ['the local checkout', chat({ ...RECORDED, worktreePath: undefined }), [LOCAL, DOT, QUOTA, CHANGES]],
  [
    'the additional folders a session was created with, marking a missing one',
    chat({ inputFolders: ['/w/briefs', '/w/art'], missingInputFolders: ['/w/art'] }),
    [LOCAL, DOT, QUOTA, INPUTS, CHANGES],
  ],
  ['a checkout with no branch', { mockBranch: undefined }, [LOCAL, CHANGES]],
  ['a worktree with no recorded base', chat(WORKTREE), [MOVABLE, DOT, QUOTA, CHANGES]],
  [
    'a worktree on its recorded branch',
    chat(RECORDED),
    [MOVABLE, DOT, branch('feat/quota from release/stable'), CHANGES],
  ],
  [
    'a worktree that left its recorded branch',
    { ...chat(RECORDED), mockBranch: 'feat/other' },
    [MOVABLE, DOT, branch('feat/other'), CHANGES],
  ],
  ['a session that cannot move', chat(WORKTREE), [FIXED, DOT, QUOTA, CHANGES], { fixed: true }],
  ['a workspace tab, where the review cannot open', chat(), [LOCAL, DOT, QUOTA], { inColumn: false }],
  ['a temporary session', chat({ temporary: true }), [TEMPORARY, DOT, QUOTA, CHANGES]],
  [
    'a temporary session with no changes',
    { ...chat({ temporary: true }), mockChanges: { ...CHANGED, files: [] } },
    [TEMPORARY, DOT, QUOTA],
  ],
  ['a temporary session with no project', chat({ temporary: true, noProject: true }), [TEMPORARY]],
  ['a session with no project: nothing', chat({ noProject: true }), []],
  ['a session that does not exist yet: nothing', chat({ id: '__LOCALID_1' }), []],
  ['a listed session, with no move yet', listed(), [FIXED, DOT, QUOTA, CHANGES]],
  ['a listed temporary session', listed({ temporary: true }), [TEMPORARY, DOT, QUOTA, CHANGES]],
  ['a listed session with no project: nothing', listed({ noProject: true }), []],
  ['a session the list has not either: nothing', { mockChat: null }, []],
])('shows %s', (_case, over, expected, options) => {
  Object.assign(state, { mockChanges: CHANGED }, over);
  renderStrip(options);
  expect(parts()).toEqual(expected);
});

it('reads the changes of a session it only knows from the list', () => {
  Object.assign(state, listed());
  renderStrip();
  expect(changesOptions).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', chatId: 'chat-1' }));
});

it('identifies the remote worker after the first message', async () => {
  const { getActiveDaemon, setActiveDaemon } = await import('@/lib/daemon/active-daemon');
  const original = getActiveDaemon();
  try {
    setActiveDaemon({
      id: 'studio',
      kind: 'remote',
      label: 'Studio Server',
      baseUrl: 'https://worker.example',
      token: 'test',
    });
    renderStrip();
    expect(screen.getByTestId('composer-worktree-trigger')).toHaveTextContent('Studio Server');
  } finally {
    setActiveDaemon(original);
  }
});

const bot = { id: 'b', chatId: 'chat-1', name: 'Coordinator' } as ProjectBot;

/** The project of the session, as Cloud last listed it, with these members. */
function shareWith(names: string[] | null) {
  const project = { id: 'shared', name: 'Atlas Web', membershipId: 'mine', role: 'owner' } as CloudProject;
  const known = { profile: { id: 'me', name: 'Ana' }, projects: [project], savedAt: '', members: {} } as KnownCloud;
  if (names) known.members.mine = { savedAt: '', list: names.map((name) => ({ name }) as KnownMember) };
  bindLocalProject({ profile: known.profile, signal: new AbortController().signal } as Account, project, 'p1');
  act(() => useKnownCloud.setState({ known }));
}
const STUDIO = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example',
  token: 't',
} as const;
const COORDINATOR = { coordinator: true };
const ALONE = undefined;
const TEAM = ['Ana', 'Olivia'];

it.each<[string, Partial<ProjectBot>, string[] | null | undefined, boolean, string]>([
  ['Coordinator in a project only you use', COORDINATOR, ALONE, false, ''],
  ['Coordinator in a shared project nobody joined yet', COORDINATOR, ['Ana'], false, ''],
  ['Coordinator in a project with a teammate', COORDINATOR, TEAM, false, 'Private to you'],
  ['Coordinator in a shared project whose members are not known', COORDINATOR, null, false, 'Private to you'],
  ['Coordinator on another computer', COORDINATOR, ALONE, true, 'Studio'],
  ['Coordinator on another computer, with a teammate', COORDINATOR, TEAM, true, 'Private to you · Studio'],
  ['a private specialist only you use', {}, ALONE, false, 'Your folder·feat/quota'],
  ['a private specialist, with a teammate', {}, TEAM, false, 'Private to youYour folder·feat/quota'],
  ['a shared bot', { shared: true }, TEAM, false, 'Shared with the projectYour folder·feat/quota'],
])('says who reads the conversation where others could: %s', async (_, over, members, remote, expected) => {
  const { getActiveDaemon, setActiveDaemon } = await import('@/lib/daemon/active-daemon');
  const original = getActiveDaemon();
  onTestFinished(() => {
    setActiveDaemon(original);
    localStorage.clear();
    act(() => {
      useKnownCloud.setState({ known: null });
      useDirectory.setState({ entries: new Map() });
    });
  });
  if (remote) setActiveDaemon(STUDIO);
  if (members !== undefined) shareWith(members);
  const bots = [{ ...bot, ...over }];
  act(() => useDirectory.setState({ entries: new Map([['p1', { data: { bots } as BotDirectory, loading: false }]]) }));
  Object.assign(state, chat(), { mockChanges: CHANGED });
  renderStrip();
  expect(screen.queryByTestId('composer-bottom-strip')?.textContent ?? '').toMatch(
    expected && !over.coordinator ? new RegExp(`^${expected}`) : new RegExp(`^${expected}$`),
  );
  expect(screen.queryByTestId('composer-changes') !== null).toBe(!over.coordinator);
});
