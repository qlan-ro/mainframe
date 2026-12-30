// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { AutomationInteractionSummary } from '@qlan-ro/mainframe-types';
import type { CloudArtifact, CloudArtifactReview } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { jamesMember, oliviaMember, ownerProject, pendingLink, sampleIssue } from '../../cloud-team/__tests__/fixtures';
import type { OwnDraft } from '../../projects/page/drafts';
import type { SharedLibrary } from '../../projects/page/shared-library';
import type { Notice } from '../../cloud/notices';
import type { Proposal } from '../../projects/consults/use-pending-proposals';
import type { WaitingBotChat } from '../../shared-bots/listed-chats';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { heldChat } from '../../session-moves/__tests__/person-worker';
import { offerOf } from '../../session-moves/__tests__/hand-off-fixtures';
import type { WaitingHandOffs } from '../../session-moves/waiting-hand-offs';
import { describeNeed } from '../describe';
import { neededIn, needsYou, sentInvitations, waitingElsewhere, type NeedsYouSources } from '../needs-you';
import { stoppedMoves, type Move } from '../../session-moves/moves';
import { describeNotice, noticeItems, type NoticeItem } from '../notices';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const session = (custom: object) =>
  ({ id: 's', title: 'Check the export', custom: { projectId: 'local', ...custom } }) as SessionItem;
const artifact = { id: 'a', title: 'Brand guide', latestVersion: 3 } as CloudArtifact;
const asked = {
  id: 'r',
  artifactId: 'a',
  version: 2,
  authorId: 'mem-olivia',
  reviewerId: 'mem-james',
  reviewedAt: null,
};
const library = (review: object = asked): SharedLibrary => ({
  project: ownerProject,
  artifacts: [artifact],
  reviews: [review as CloudArtifactReview],
  members: [jamesMember, oliviaMember],
});
const draft = (version: number, revision = 2) => {
  const base = { cloudProjectId: ownerProject.id, artifactId: 'a', version };
  return { draft: { id: 'd', title: 'My copy', base, revision, publishedRevision: 1 }, projectId: 'local' } as OwnDraft;
};
const mine = { ...sampleIssue, assigneeId: ownerProject.membershipId };
const shared = { projects: [ownerProject], libraries: [{ ...library(), reviews: [] }] };
const interaction = { id: 'form', runId: 'run', title: 'Approve the release' } as AutomationInteractionSummary;
const offered = (status: 'pending' | 'accepted' = 'pending') => ({
  offer: offerOf({ status }),
  from: 'Olivia',
  project: ownerProject,
});
const taken = {
  held: {
    ...heldChat({ completed: true, projectId: ownerProject.id }),
    worker: { id: 'studio', label: 'Studio' },
    publicKey: 'studio-key',
  },
  project: ownerProject,
};
const device = { offer: offerOf(), to: 'Olivia', project: ownerProject, chatId: 'c1', workerId: 'local' };
const handOffs = (over: Partial<WaitingHandOffs>) => ({
  handOffs: { offers: [], taken: [], devices: [], held: [], ...over },
});
const from = { membershipId: 'mem-olivia', name: 'Olivia' };
const news = { id: 7, projectId: ownerProject.id, itemId: 'share', from, createdAt: '2026-12-22T00:00:00Z' };
const arrived = (notice: Partial<Notice>, known = {}) =>
  noticeItems([notice as Notice], {
    projects: [ownerProject],
    libraries: [],
    sharesOf: () => undefined,
    ...known,
  });
const lost = { kind: 'ended', id: 'ended:old', itemId: 'old', projectName: 'Harbor' } as const;
const proposal = {
  home: { workerId: 'here', projectId: 'local', chatId: 'home' },
  coordinator: 'Atlas',
  project: 'Fieldnotes',
  elsewhere: false,
  row: { id: 'h', question: 'Check the launch dates', name: 'Finch' },
} as Proposal;
const botChat = {
  localId: 'local',
  entry: { id: 'b', kind: 'direct', title: 'Check the logo', bot: { id: 'designer', name: 'Designer' } },
} as WaitingBotChat;
const names = {
  local: (id: string) => (id === 'local' ? 'Fieldnotes' : undefined),
  run: () => 'local',
  worker: () => 'Studio',
};

it.each<[string, Partial<NeedsYouSources>, (string | undefined)[][]]>([
  [
    'a permission on a chat that has not been opened',
    { sessions: [session({ hasPending: true, waitingReason: 'permission', waitingText: 'git push' })] },
    [['Check the export', 'Wants to run git push', 'Fieldnotes']],
  ],
  [
    'a plan to review',
    { sessions: [session({ hasPending: true, waitingReason: 'plan' })] },
    [['Check the export', 'Plan ready to review', 'Fieldnotes']],
  ],
  [
    'a session that asks',
    { sessions: [session({ hasPending: true })] },
    [['Check the export', 'Waiting for your answer', 'Fieldnotes']],
  ],
  [
    'a chat whose question only the Computer Use helper can take',
    { sessions: [session({ computerWaiting: 'app' })] },
    [['Check the export', 'Approve an app on the Mac’s screen', 'Fieldnotes']],
  ],
  [
    'a chat whose next press of a risky button waits there',
    { sessions: [session({ computerWaiting: 'press' })] },
    [['Check the export', 'Approve one press on the Mac’s screen', 'Fieldnotes']],
  ],
  [
    'a shared bot that asks, by the bot’s name',
    { botChats: [botChat] },
    [['Designer', 'Waiting for your answer', 'Fieldnotes']],
  ],
  ['no working session', { sessions: [session({ displayStatus: 'working' })] }, []],
  [
    'an automation’s question',
    { interactions: [interaction] },
    [['Approve the release', 'Automation waiting for you', 'Fieldnotes']],
  ],
  [
    'a review asked of this person',
    { libraries: [library()] },
    [['Brand guide v2', 'Olivia asked for your review', 'Northwind']],
  ],
  ['no review they already did', { libraries: [library({ ...asked, reviewedAt: '2026-12-20T00:00:00Z' })] }, []],
  ['no review asked of a teammate', { libraries: [library({ ...asked, reviewerId: 'mem-olivia' })] }, []],
  [
    'a chat a member offers',
    handOffs({ offers: [offered()] }),
    [['Fix the checkout total', 'Olivia handed you this chat', 'Northwind']],
  ],
  [
    'a take-over that was not finished',
    handOffs({ offers: [offered('accepted')] }),
    [['Fix the checkout total', 'Finish taking over from Olivia', 'Northwind']],
  ],
  [
    'a chat taken over but never opened',
    handOffs({ taken: [taken] }),
    [['Fix the checkout total', 'Yours now, not opened yet', 'Northwind']],
  ],
  [
    'a chat held up by the recipient’s device',
    handOffs({ devices: [device] }),
    [['Fix the checkout total', 'Check Olivia’s new device', 'Northwind']],
  ],
  [
    'a draft whose artifact moved on',
    { ...shared, drafts: [draft(2)] },
    [['My copy', 'v3 is newer than your draft', 'Northwind']],
  ],
  ['no draft without changes of their own', { ...shared, drafts: [draft(2, 1)] }, []],
  ['no draft of the latest version', { ...shared, drafts: [draft(3)] }, []],
  [
    'a task assigned to them',
    { ...shared, issues: [mine] },
    [['Finalize launch brief', 'Assigned to you', 'Northwind']],
  ],
  ['no finished task', { ...shared, issues: [{ ...mine, status: 'done' }] }, []],
  ['no task of a teammate', { ...shared, issues: [sampleIssue] }, []],
  [
    'what a coordinator proposed',
    { proposals: [proposal] },
    [['Check the launch dates', 'Atlas proposes asking Finch', 'Fieldnotes']],
  ],
])('lists %s', (_, sources, expected) => {
  const items = needsYou({ sessions: [], interactions: [], ...sources });
  expect(items.map((item) => Object.values(describeNeed(item, names)))).toEqual(expected);
});

it.each<[string, NoticeItem[], (string | undefined)[][]]>([
  [
    'a shared session by its title',
    arrived({ ...news, kind: 'session' }, { sharesOf: () => [{ id: 'share', title: 'Pricing copy' }] }),
    [['Pricing copy', 'Olivia shared it with you', 'Northwind']],
  ],
  [
    'a shared session whose title isn’t known',
    arrived({ ...news, kind: 'session' }),
    [['Shared session', 'Olivia shared it with you', 'Northwind']],
  ],
  ['no session they stopped sharing', arrived({ ...news, kind: 'session' }, { sharesOf: () => [] }), []],
  [
    'a published artifact by its title once that is known',
    arrived({ ...news, kind: 'artifact', itemId: 'a' }, { libraries: [library()] }),
    [['Brand guide', 'Olivia published it', 'Northwind']],
  ],
  ['no artifact that is gone', arrived({ ...news, kind: 'artifact', itemId: 'gone' }, { libraries: [library()] }), []],
  ['a project they lost', arrived(lost), [['Harbor', 'You no longer have access', undefined]]],
  ['no loss of a project they are back in', arrived({ ...lost, itemId: ownerProject.id }), []],
  ['no news from a project they lost', arrived({ ...news, kind: 'session' }, { projects: [] }), []],
])('tells the news of %s', (_, items, expected) => {
  expect(items.map((item) => Object.values(describeNotice(item)))).toEqual(expected);
});

it('puts stopped work first, then what teammates wait for, then the person’s own tasks', () => {
  const items = needsYou({
    sessions: [session({ hasPending: true })],
    botChats: [botChat],
    interactions: [interaction],
    projects: [ownerProject],
    issues: [mine],
    libraries: [library()],
    drafts: [draft(2)],
    ...handOffs({ offers: [offered()], taken: [taken], devices: [device] }),
  });
  const forTeammates = ['review', 'offer', 'taken', 'device'];
  expect(items.map(({ kind }) => kind)).toEqual([
    'session',
    'bot',
    'automation',
    ...forTeammates,
    'conflict',
    'assigned',
  ]);
  expect(neededIn(items, 'local', ownerProject.id, () => 'elsewhere').map(({ kind }) => kind)).toEqual([
    'session',
    'bot',
    ...forTeammates,
    'conflict',
    'assigned',
  ]);
  expect(neededIn(items, 'elsewhere', undefined, () => 'elsewhere').map(({ kind }) => kind)).toEqual(['automation']);
});

it('keeps a chat taken over in a project the person left off every project page', () => {
  const left = { held: { ...taken.held, projectId: 'left' } };
  const items = needsYou({ sessions: [], interactions: [], ...handOffs({ taken: [left] }) });
  expect(items).toHaveLength(1);
  expect(neededIn(items, 'local', undefined, () => undefined)).toEqual([]);
});

it('lists sessions that wait on other workers, by their own project, including offline workers', () => {
  const list = { items: [session({ hasPending: true }), session({})], projects: [{ id: 'local', name: 'Garden' }] };
  const entry = { ...list, bots: {}, unread: [], online: true } as never;
  const question = {
    ...list,
    items: [session({ hasPending: true, waitingReason: 'question', waitingText: 'Which report?' })],
    online: true,
  } as never;
  const workers = { here: entry, studio: entry, desk: question, den: { ...list, online: false } as never };
  const items = needsYou({ sessions: [], elsewhere: waitingElsewhere(workers, 'here'), interactions: [] });
  expect(items.map((item) => Object.values(describeNeed(item, names)))).toEqual([
    ['Check the export', 'Waiting for you on Studio', 'Garden'],
    ['Check the export', 'Studio · Asks: Which report?', 'Garden'],
    ['Check the export', 'Studio is offline', 'Garden'],
  ]);
  expect(neededIn(items, 'local', undefined, () => undefined)).toEqual([]);
});

it('lists a chat whose hand-off stopped, on this worker or another, and none that is on its way', () => {
  const failed = { kind: 'failed', problem: { title: 'Offline', detail: '' }, again: { projectId: 'p9' } } as const;
  const chat = session({});
  const move = (sourceId: string, state: Move['state']): Move => ({
    moveId: sourceId,
    sourceId,
    chatId: chat.remoteId ?? chat.id,
    to: 'Studio',
    state,
  });
  const entry = { items: [chat], projects: [], bots: {}, unread: [], online: true } as never;
  const listed = (state: Move['state']) => {
    const moves = [move('here', state), move('den', state)];
    const elsewhere = waitingElsewhere({ den: entry }, 'here', moves);
    return needsYou({ sessions: [chat], stoppedOf: stoppedMoves(moves, 'here'), elsewhere, interactions: [] });
  };
  expect(listed(failed).map((item) => describeNeed(item, names).ask)).toEqual([
    'Couldn’t hand off',
    expect.stringMatching(/ · Couldn’t hand off$/),
  ]);
  expect(listed({ kind: 'held', problem: failed.problem }).map((item) => describeNeed(item, names).ask)[0]).toBe(
    'Moved to Studio, not opened yet',
  );
  expect(listed({ kind: 'moving', phase: 'stage' })).toEqual([]);
});

it('shows a proposal on the page of its project, unless its chat is on another worker', () => {
  const inProject = (over: object) =>
    neededIn(
      needsYou({ sessions: [], interactions: [], proposals: [{ ...proposal, ...over }] }),
      'local',
      undefined,
      () => undefined,
    );
  expect(inProject({})).toHaveLength(1);
  expect(inProject({ elsewhere: true })).toEqual([]);
});

it('tells an expired invitation link from one that still works', () => {
  const old = { ...pendingLink, id: 'old', expiresAt: '2026-12-21T12:00:00Z' };
  const asks = sentInvitations(ownerProject, [pendingLink, old], NOW).map((i) => describeNeed(i, names));
  expect(asks.map(({ title, ask }) => [title, ask])).toEqual([
    ['An invitation link is unused', 'Expires Dec 30'],
    ['An invitation link expired', 'Expired Dec 21'],
  ]);
});
