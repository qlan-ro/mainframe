import { expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { useDirectory } from '@/features/projects/bot-listings';
import { CHAT, changesOptions, renderStrip, state } from './bottom-strip-fixture';

const WORKTREE = { worktreePath: '/repo/.worktrees/q' };
const RECORDED = { ...WORKTREE, branchName: 'feat/quota', baseBranch: 'release/stable' };
const CHANGED = { files: [{ path: 'a.ts' }], totalAdditions: 1, totalDeletions: 0, pending: false, error: false };

const DOT = ['·', 'aria-hidden'];
const LOCAL = ['Local', 'Runs in the local checkout, repo. Move to a worktree', '/Users/me/repo'];
const MOVABLE = ['Worktree', 'Runs in a worktree, q. Worktree options', '/repo/.worktrees/q'];
const FIXED = ['Worktree', 'Runs in a worktree, q', '/repo/.worktrees/q'];
const TEMPORARY = [
  'Temporary · deleted when closed',
  'Temporary, deleted when closed. Fixed when the session was created',
  'aria-disabled',
];
const branch = (label: string) => [label, `Branch ${label}. Manage branches`, label];
const QUOTA = branch('feat/quota');
const CHANGES = ['Review 1 file+1−0', 'Review 1 file'];
const INPUTS = ['+2', 'Also uses: /w/briefs, /w/art (missing on this worker)'];

/** Each part of the strip, left to right: what it shows, its accessible name, its tooltip, what it is marked as. */
const parts = () =>
  [...(screen.queryByTestId('composer-bottom-strip')?.children ?? [])].map((part) =>
    [
      part.textContent,
      part.getAttribute('aria-label'),
      (part.matches('[title]') ? part : part.querySelector('[title]'))?.getAttribute('title'),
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

const bot = { id: 'b', chatId: 'chat-1', name: 'Atlas' } as ProjectBot;

it.each<[string, Partial<ProjectBot>, Partial<typeof state>, string]>([
  ['Home’s assistant', { coordinator: true }, chat({ noProject: true }), 'Private to you · This Mac'],
  ['a project’s coordinator', { coordinator: true }, chat(), 'Private to you · This Mac'],
  ['a private specialist', {}, chat(), 'Private to youLocal·feat/quota'],
  ['a shared bot', { shared: true }, chat(), 'Shared with the projectLocal·feat/quota'],
])('says who reads the conversation of %s', (_, over, session, expected) => {
  const bots = [{ ...bot, ...over }];
  act(() => useDirectory.setState({ entries: new Map([['p1', { data: { bots } as BotDirectory, loading: false }]]) }));
  Object.assign(state, session, { mockChanges: CHANGED });
  renderStrip();
  expect(screen.getByTestId('composer-bottom-strip')).toHaveTextContent(new RegExp(`^${expected}`));
  expect(screen.queryByTestId('composer-changes') !== null).toBe(!over.coordinator);
  act(() => useDirectory.setState({ entries: new Map() }));
});
