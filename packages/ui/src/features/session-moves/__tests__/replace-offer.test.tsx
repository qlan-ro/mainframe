/** What the review says a hand-off ends or leaves behind: an earlier offer, an unsent message. Only the network is fake. */
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { useDraftContent } from '../../chat/composer/draft-content/draft-content-store';
import { useFileReferences } from '../../chat/file-reference/file-reference-store';
import { resetOutbox } from '../../chat/outbox/__tests__/outbox-kit';
import { useOpenComposer } from '../../chat/outbox/open-composers';
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';

import { noteSessionKey, usePendingNotesStore } from '../../editor/inline-comments/pending-notes-store';
import { moveOf } from '../moves';
import { refreshOffers } from '../offers';
import { fakeCloud } from './fake-cloud';
import { conversation, offerOf, SOURCE_ID, type Routes } from './hand-off-fixtures';
import { ready, show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn() }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: 'http://studio', token: 't' }),
}));

const { HandOffDialog } = await import('../MoveDialog');
const close = vi.fn();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => fake.change.mockResolvedValue(undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  resetOutbox();
  useDraftContent.setState({ byThread: {} });
  useFileReferences.setState({ byThread: {} });
  usePendingNotesStore.setState({ bySession: {} });
});

/** What the message box says once the move it closed for stopped. */
function whyItStayed(): string {
  const state = moveOf('local', 'c1')?.state;
  return state?.kind === 'failed' ? `${state.problem.title}. ${state.problem.detail}` : '';
}

/** The owner's worker holds `offer`, and refuses to move or offer the chat until it is released. */
async function review(
  kind: 'worker' | 'member',
  name: string,
  offer: CloudHandoffOffer = offerOf(),
  over: Routes = {},
) {
  const cloud = fakeCloud([offer]);
  const state = { offerId: offer.id as string | null, held: true };
  const row = () => ({ chatId: 'c1', projectId: offer.projectId, recipientId: offer.recipientId, sourceId: SOURCE_ID });
  await signIn(cloud, {
    'GET /api/projects/handoffs': () => ({
      publicKey: 'k',
      outgoing: state.held ? [{ ...row(), offerId: state.offerId, prepared: false, chatDeleted: false }] : [],
      incoming: [],
    }),
    'POST /api/chats/c1/move/offer/release': () => {
      state.held = false;
      return true;
    },
    'POST /api/chats/c1/move/offer': () => {
      expect(state.held).toBe(false);
      Object.assign(state, { held: true, offerId: null });
      return { sourceId: SOURCE_ID, offerId: null, prepared: false };
    },
    'POST /api/chats/c1/move/offer/sent': ({ offerId }: { offerId: string }) => {
      state.offerId = offerId;
      return { sourceId: SOURCE_ID, offerId, prepared: false };
    },
    'POST /api/chats/c1/move/commit': (body: { link: unknown }) => {
      expect(state.held).toBe(false);
      return body.link;
    },
    'POST /api/projects/dest-north/continuations/discard': true,
    ...over,
  });
  localStorage.setItem(
    'mf:worker-bindings',
    JSON.stringify({ [JSON.stringify(['local', 'p1', 'studio'])]: 'dest-north' }),
  );
  const suggestion = { requestId: 'r', target: { kind, name }, nextStep: null };
  const request = { chatId: 'c1', localId: 'p1', title: conversation.title, adapterId: 'claude', suggestion };
  show(<HandOffDialog request={request} close={close} />);
  await ready(name);
  const steps = (...names: string[]) => cloud.log.filter((step) => names.includes(step));
  return { cloud, state, steps };
}

it('says that a move withdraws the offer, and withdraws it only once the chat is copied', async () => {
  const { cloud, steps } = await review('worker', 'Studio server');
  expect(await screen.findByText('This withdraws your offer to Olivia.')).toBeVisible();
  expect(cloud.state.offers[0]!.status).toBe('pending');
  press('Hand off to Studio server');
  await waitFor(() => expect(steps('worker arrived')).toHaveLength(1));
  expect(cloud.state.offers[0]!.status).toBe('withdrawn');
  const order = ['worker stage', 'cloud supersede', 'worker release', 'worker commit'];
  expect(steps(...order)).toEqual(order);
});

it('withdraws the offer when the chat goes to somebody else', async () => {
  const { cloud, state, steps } = await review('member', 'Noah');
  expect(await screen.findByText('This withdraws your offer to Olivia.')).toBeVisible();
  press('Hand off to Noah');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(cloud.state.offers.map(({ recipientId, status }) => [recipientId, status])).toEqual([
    ['m-noah', 'pending'],
    ['m-olivia', 'withdrawn'],
  ]);
  expect(state).toEqual({ held: true, offerId: 'o2' });
  const order = ['cloud supersede', 'worker release', 'worker offer', 'cloud handoffs', 'worker sent'];
  expect(steps(...order)).toEqual(order);
});

it.each([
  ['worker', 'Studio server'],
  ['member', 'Noah'],
] as const)('moves nothing when the recipient accepts just before a hand-off to a %s', async (kind, name) => {
  const { cloud, state, steps } = await review(kind, name);
  await screen.findByTestId('hand-off-withdraws');
  cloud.state.offers = [offerOf({ status: 'accepted', decidedAt: 'then' })];
  press(`Hand off to ${name}`);
  if (kind === 'worker')
    await waitFor(() => expect(whyItStayed()).toMatch(/Olivia accepted this session.*take it back/));
  else expect(await screen.findByRole('alert')).toHaveTextContent(/Olivia accepted this session.*take it back/);
  expect(cloud.state.offers).toMatchObject([{ status: 'accepted' }]);
  expect(state).toEqual({ held: true, offerId: 'o1' });
  expect(steps('worker release', 'worker commit', 'worker offer')).toEqual([]);
  await waitFor(() => expect(steps('worker discard')).toHaveLength(kind === 'worker' ? 1 : 0));
});

it('can’t be confirmed any more once the recipient accepted', async () => {
  const { cloud } = await review('member', 'Noah');
  cloud.state.offers = [offerOf({ status: 'accepted', decidedAt: 'then' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(screen.getByRole('alert')).toHaveTextContent('Olivia accepted this session');
  expect(screen.getByRole('button', { name: 'Hand off to Noah' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});

it('goes on after a lost answer to the withdrawal', async () => {
  const { cloud, steps } = await review('worker', 'Studio server');
  await screen.findByTestId('hand-off-withdraws');
  cloud.state.loseSupersede = true;
  press('Hand off to Studio server');
  await waitFor(() => expect(steps('worker arrived')).toHaveLength(1));
  expect(steps('cloud supersede')).toHaveLength(1);
  expect(steps('worker commit')).toHaveLength(1);
});

it('asks first when another of this person’s devices made an offer meanwhile', async () => {
  const { cloud, steps } = await review('worker', 'Studio server', offerOf({ status: 'declined' }));
  expect(screen.queryByTestId('hand-off-withdraws')).toBeNull();
  cloud.state.offers = [offerOf({ recipientId: 'm-noah' })];
  press('Hand off to Studio server');
  await waitFor(() => expect(whyItStayed()).toContain('This session is offered to Noah'));
  expect(steps('cloud supersede', 'worker commit')).toEqual([]);
});

it.each([
  ['says that an unsent message stays', 'c1', 'one more thing', 1],
  ['doesn’t mention the unsent message of another chat', 'c2', 'one more thing', 0],
  ['doesn’t mention an empty composer', 'c1', '', 0],
])('%s when the chat goes to a person', async (_what, threadId, text, notes) => {
  renderHook(() => useOpenComposer(threadId, () => ({ text, attachments: [] }), vi.fn()));
  await review('member', 'Noah');
  expect(screen.queryAllByText(/^Your unsent message doesn’t go along/)).toHaveLength(notes);
});

const note = { filePath: 'a.ts', startLine: 2, endLine: 2, lineContent: 'x' };
const comment = () => useDraftContent.getState().add('c1', [{ ...note, kind: 'code', note: 'use let' }]);
const typeComment = () =>
  usePendingNotesStore.getState().put(noteSessionKey('c1', 'p1'), { ...note, id: 'n', text: 'use let' });

it.each([
  ...(['failed', 'uncertain', 'returned', 'placed'] as const).map(
    (state) => [`a ${state} message`, () => add({ chat: 'c1', state, message: { text: 'one more thing' } })] as const,
  ),
  ['a comment in the message', comment] as const,
  ['a comment that was typed and not added', typeComment] as const,
])('says that %s stays when the chat goes to a person', async (_what, leave) => {
  leave();
  await review('member', 'Noah');
  expect(screen.getByText('Your unsent message doesn’t go along')).toBeVisible();
});

it.each([
  ['a comment in the message', comment],
  ['a comment that was typed and not added', typeComment],
])('names %s, which stays in the files here, when the chat goes to another worker', async (_what, leave) => {
  leave();
  await review('worker', 'Studio server');
  expect(screen.getByTestId('hand-off-stays')).toHaveTextContent('Not going along with your message: 1 code note');
  expect(screen.queryByTestId('hand-off-unsent')).toBeNull();
});

it('names a referenced file, which only the worker it was chosen for can read', async () => {
  const reference = { name: 'plan.md' } as never;
  useFileReferences.getState().choose('c1', { reference, workerId: 'local' });
  await review('worker', 'Studio server');
  expect(screen.getByTestId('hand-off-stays')).toHaveTextContent(
    'Not going along with your message: 1 referenced file',
  );
});

it('says nothing about a message that goes along to another worker', async () => {
  add({ chat: 'c1', state: 'failed', message: { text: 'one more thing' } });
  await review('worker', 'Studio server');
  expect(screen.queryByTestId('hand-off-stays')).toBeNull();
});

const PLAN = { name: 'plan.txt', file: new File(['a'], 'plan.txt') };
const attach = (...files: object[]) =>
  renderHook(() => useOpenComposer('c1', () => ({ text: 'see this', attachments: files as never }), vi.fn()));

it.each([
  ['worker', 'Studio server', [PLAN], 1],
  ['worker', 'Studio server', [], 0],
  ['member', 'Noah', [PLAN], 0],
] as const)(
  'says before a move to a %s (%s) that quitting loses attachments (%j)',
  async (kind, name, files, notes) => {
    attach(...files);
    await review(kind, name);
    expect(screen.queryAllByText(/^If you quit Mainframe before the session arrives/)).toHaveLength(notes);
  },
);

const row = (message: object) => add({ chat: 'c1', state: 'failed', message: { text: 'see this', ...message } });
it.each([
  ['nothing about files that the worker has', { attachmentIds: ['up-1'] }, null],
  ['that a message that failed loses the files that were not uploaded', { attachments: [PLAN] }, 'its attachments'],
])('says %s', async (_what, message, lost) => {
  row(message);
  await review('worker', 'Studio server');
  const note = screen.queryByTestId('hand-off-unsent-files');
  if (lost === null) expect(note).toBeNull();
  else expect(note).toHaveTextContent(`your unsent message loses ${lost}.`);
});

it('says in one note what stays and what quitting loses', async () => {
  comment();
  row({ attachmentIds: ['up-1'] });
  attach(PLAN);
  await review('worker', 'Studio server');
  const [note, ...others] = screen.getAllByRole('alert');
  expect(others).toEqual([]);
  expect(note).toHaveTextContent('Not going along with your message: 1 code note');
  expect(note).toHaveTextContent('your unsent message loses some of its attachments.');
});
