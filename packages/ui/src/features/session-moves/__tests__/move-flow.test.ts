import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type {
  MoveConversation,
  MoveLink,
  MoveReview,
  MovedState,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { Chat, PrivateForkRow } from '@qlan-ro/mainframe-types';
import { planMove, recoverMove, runMove, MoveRefused, type RunMove } from '../move-flow';
import type { MoveRecord } from '../recovery';

const rows: PrivateForkRow[] = [
  { role: 'user', text: 'Fix the build', complete: true },
  { role: 'assistant', text: 'Done.', complete: true },
];
const manifest = { fingerprint: 'fp-1' } as MoveReview['git']['manifest'];
const empty = { total: 0, items: [] };
const review: MoveReview = {
  updatedAt: 't1',
  shared: false,
  losses: [],
  scheduled: [],
  git: {
    manifest,
    commits: empty,
    staged: empty,
    unstaged: empty,
    ignored: empty,
    secrets: empty,
    branch: 'main',
    payloadBytes: 1024,
  },
};
const advert = { objectFormat: 'sha1', tips: [] };
const state: MovedState = {
  settings: { adapterId: 'claude', model: 'opus', permissionMode: 'default', planMode: false, effort: 'high' },
  pinned: true,
  tags: [{ name: 'release', color: 'teal' }],
  pullRequests: [],
  bookmarks: [{ row: 0, excerpt: 'Start', turnTime: 7 }],
};
const conversation: MoveConversation = { title: 'T', adapterId: 'claude', updatedAt: 't1', rows, state };
const bundle = new TextEncoder().encode('bundle').buffer as ArrayBuffer;
const chat = { id: 'dest-chat' } as Chat;
const target = {
  sourceId: 'local',
  chatId: 'c1',
  workerId: 'studio',
  projectId: 'p9',
  adapterId: 'claude',
};

function ports() {
  const links = new Map<string, MoveLink>();
  const source = {
    status: vi.fn(async () => links.get('c1') ?? null),
    review: vi.fn(async () => review),
    conversation: vi.fn(async () => conversation),
    commit: vi.fn(async (_: string, link: MoveLink, ..._reviewed: unknown[]) => (links.set('c1', link), link)),
  };
  const destination = {
    advertise: vi.fn(async () => advert),
    stage: vi.fn(async (_: string, body: { moveId: string }) => ({ moveId: body.moveId, fingerprint: 'fp-1' })),
    activate: vi.fn(async (_projectId: string, _receipt: unknown) => chat),
    discard: vi.fn(async () => true),
  };
  const transfer = {
    exportBundle: vi.fn(async () => bundle),
    uploadBundle: vi.fn(async (_: string, moveId: string, files: ArrayBuffer) => ({
      moveId,
      fingerprint: 'fp-1',
      bytes: files.byteLength,
    })),
  };
  const saved = new Map<string, MoveRecord>();
  const recovery = { save: (r: MoveRecord) => saved.set(r.moveId, r), drop: (id: string) => saved.delete(id) };
  return { source, destination, transfer, recovery, saved, links };
}

async function run(p: ReturnType<typeof ports>, over: Partial<RunMove> = {}) {
  const plan = await planMove(target, p.source, p.destination);
  return runMove({ plan, ...p, cancelled: () => false, ...over });
}

describe('runMove', () => {
  it('streams the files, stages the reviewed rows and state, commits once and activates with only the receipt', async () => {
    const p = ports();
    const outcome = await run(p);
    expect(outcome).toMatchObject({ kind: 'moved', chat });
    const staged = p.destination.stage.mock.calls[0]![1] as { rows: PrivateForkRow[]; moveId: string };
    expect(staged).toMatchObject({ rows, title: 'T', manifest, state });
    expect(staged).not.toHaveProperty('bundle');
    expect(p.transfer.uploadBundle).toHaveBeenCalledWith('p9', staged.moveId, bundle);
    expect(p.source.review).toHaveBeenCalledWith('c1', advert);
    const link = { moveId: staged.moveId, workerId: 'studio', projectId: 'p9', fingerprint: 'fp-1' };
    const check = { advert, fingerprint: 'fp-1', updatedAt: 't1' };
    expect(p.source.commit.mock.calls).toEqual([['c1', link, check, state.settings]]);
    expect(p.destination.activate).toHaveBeenCalledWith('p9', { moveId: staged.moveId, fingerprint: 'fp-1' });
    expect(p.destination.discard).not.toHaveBeenCalled();
    expect(p.saved.size).toBe(0);
  });

  it('moves a chat from an older worker, which sends no state', async () => {
    const p = ports();
    p.source.conversation.mockResolvedValue({ ...conversation, state: undefined });
    expect(await run(p)).toMatchObject({ kind: 'moved', chat });
    expect(p.destination.stage).toHaveBeenCalledWith('p9', expect.objectContaining({ state: undefined }));
  });

  it.each([
    ['before export', 1],
    ['after staging', 3],
  ])('cancelled %s: discards what was staged and never commits', async (_, after) => {
    const p = ports();
    let checks = 0;
    const outcome = await run(p, { cancelled: () => ++checks >= after });
    expect(outcome).toEqual({ kind: 'cancelled' });
    expect(p.source.commit).not.toHaveBeenCalled();
    expect(p.destination.discard).toHaveBeenCalledTimes(p.transfer.uploadBundle.mock.calls.length);
    expect(p.saved.size).toBe(0);
  });

  it('ends a cancelled upload and discards what arrived', async () => {
    const p = ports();
    let stopped = false;
    p.transfer.uploadBundle.mockImplementation(async () => {
      stopped = true;
      throw new Error('aborted');
    });
    expect(await run(p, { cancelled: () => stopped })).toEqual({ kind: 'cancelled' });
    expect(p.destination.discard).toHaveBeenCalledTimes(1);
    expect(p.source.commit).not.toHaveBeenCalled();
  });

  it('refuses a conversation that is newer than the review', async () => {
    const p = ports();
    p.source.conversation.mockResolvedValue({ ...conversation, updatedAt: 't0' });
    await expect(run(p)).rejects.toBeInstanceOf(MoveRefused);
    expect(p.transfer.exportBundle).not.toHaveBeenCalled();
  });

  it('never stages files that arrived for another review', async () => {
    const p = ports();
    p.transfer.uploadBundle.mockResolvedValue({ moveId: 'm', fingerprint: 'fp-2', bytes: 6 });
    await expect(run(p)).rejects.toBeInstanceOf(MoveRefused);
    expect(p.destination.stage).not.toHaveBeenCalled();
    expect(p.destination.discard).toHaveBeenCalledTimes(1);
  });

  it('a lost commit reply that did commit is read from status and activated, never discarded', async () => {
    const p = ports();
    p.source.commit.mockImplementation(async (_: string, link: MoveLink) => {
      p.links.set('c1', link);
      throw new Error('network');
    });
    expect(await run(p)).toMatchObject({ kind: 'moved', chat });
    expect(p.destination.discard).not.toHaveBeenCalled();
  });

  it('a lost commit reply with no committed link stays unconfirmed and keeps its record', async () => {
    const p = ports();
    p.source.commit.mockRejectedValue(new Error('network'));
    expect(await run(p)).toMatchObject({ kind: 'unconfirmed' });
    expect(p.destination.discard).not.toHaveBeenCalled();
    expect([...p.saved.values()].map((r) => r.phase)).toEqual(['committing']);
  });

  it('a refused commit discards the staged import and leaves the original writable', async () => {
    const p = ports();
    p.source.commit.mockRejectedValue(new ApiRequestError('The session is shared.', [], 409));
    await expect(run(p)).rejects.toThrow('The session is shared.');
    expect(p.destination.discard).toHaveBeenCalledTimes(1);
    expect(p.saved.size).toBe(0);
  });

  it('after commit a failed activation reports the committed link, and a repeat returns the same chat', async () => {
    const p = ports();
    p.destination.activate.mockRejectedValueOnce(new Error('offline'));
    const outcome = await run(p);
    expect(outcome.kind).toBe('committed');
    expect(p.destination.discard).not.toHaveBeenCalled();
    const link = (outcome as { link: MoveLink }).link;
    expect(await p.destination.activate('p9', { moveId: link.moveId, fingerprint: link.fingerprint })).toBe(chat);
  });
});

describe('recoverMove', () => {
  const record: MoveRecord = { ...target, moveId: 'm1', fingerprint: 'fp-1', phase: 'committing' };
  const recovery = () => ({ save: vi.fn(), drop: vi.fn() });

  it.each([
    ['never cleans up a commit that may still land', 'committing', null, 0],
    ['discards a staged move that was never committed', 'staging', null, 1],
    ['discards when another move owns the session', 'committing', { ...record, moveId: 'm2' }, 1],
  ] as const)('%s', async (_, phase, status, discards) => {
    const discard = vi.fn(async () => true);
    await recoverMove({ ...record, phase }, { status: async () => status }, async () => ({ discard }), recovery());
    expect(discard).toHaveBeenCalledTimes(discards);
  });

  it('returns the committed link without discarding', async () => {
    const discard = vi.fn(async () => true);
    const r = recovery();
    const link = { moveId: 'm1', workerId: 'studio', projectId: 'p9', fingerprint: 'fp-1' };
    expect(await recoverMove(record, { status: async () => link }, async () => ({ discard }), r)).toBe(link);
    expect(discard).not.toHaveBeenCalled();
    expect(r.drop).toHaveBeenCalledWith('m1');
  });
});

it('only discards after the source has durably ruled out a late commit', async () => {
  const record: MoveRecord = { ...target, moveId: 'm1', fingerprint: 'fp-1', phase: 'committing' };
  const discard = vi.fn(async () => true);
  const recovery = { save: vi.fn(), drop: vi.fn() };
  const source = {
    status: async () => null,
    resolve: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(null),
  };
  const retry = () => recoverMove(record, source, async () => ({ discard }), recovery);
  await expect(retry()).rejects.toThrow('offline');
  expect(discard).not.toHaveBeenCalled();
  await retry();
  expect(discard).toHaveBeenCalledTimes(1);
  expect(recovery.drop).toHaveBeenCalledWith('m1');
});
