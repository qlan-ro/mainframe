import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type {
  MoveConversation,
  MoveLink,
  MoveReview,
  MovedState,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import { askSource, planMove, runMove, MoveRefused, type MoveTarget, type RunMove } from '../move-flow';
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
const target: MoveTarget = {
  sourceId: 'local',
  chatId: 'c1',
  workerId: 'studio',
  projectId: 'p9',
  adapterId: 'claude',
};

function ports() {
  const source = {
    review: vi.fn(async () => review),
    conversation: vi.fn(async () => conversation),
    commit: vi.fn(async (_: string, link: MoveLink, ..._reviewed: unknown[]) => link),
  };
  const destination = {
    advertise: vi.fn(async () => advert),
    stage: vi.fn(async (_: string, body: { moveId: string }) => ({ moveId: body.moveId, fingerprint: 'fp-1' })),
  };
  const transfer = {
    exportBundle: vi.fn(async () => bundle),
    uploadBundle: vi.fn(async (_: string, moveId: string, files: ArrayBuffer) => ({
      moveId,
      fingerprint: 'fp-1',
      bytes: files.byteLength,
    })),
  };
  return { source, destination, transfer };
}

const link: MoveLink = { moveId: 'm1', workerId: 'studio', projectId: 'p9', fingerprint: 'fp-1' };
async function run(p: ReturnType<typeof ports>, over: Partial<RunMove> = {}, to = target) {
  const plan = await planMove(to, p.source, p.destination);
  return runMove({ plan, link, ...p, cancelled: () => false, onPhase: () => undefined, ...over });
}

describe('runMove', () => {
  it('streams the files, stages the reviewed rows and state, and commits once', async () => {
    const p = ports();
    expect(await run(p)).toEqual({ kind: 'committed' });
    const staged = p.destination.stage.mock.calls[0]![1];
    expect(staged).toMatchObject({ moveId: 'm1', rows, title: 'T', manifest, state });
    expect(staged).not.toHaveProperty('bundle');
    expect(p.transfer.uploadBundle).toHaveBeenCalledWith('p9', 'm1', bundle);
    expect(p.source.review).toHaveBeenCalledWith('c1', advert);
    const check = { advert, fingerprint: 'fp-1', updatedAt: 't1' };
    expect(p.source.commit.mock.calls).toEqual([['c1', link, check, state.settings]]);
  });

  it('moves a chat from an older worker, which sends no state', async () => {
    const p = ports();
    p.source.conversation.mockResolvedValue({ ...conversation, state: undefined });
    expect(await run(p)).toEqual({ kind: 'committed' });
    expect(p.destination.stage).toHaveBeenCalledWith('p9', expect.objectContaining({ state: undefined }));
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
    expect(await run(p)).toEqual({ kind: 'stopped', error: expect.any(MoveRefused) });
    expect(p.destination.stage).not.toHaveBeenCalled();
  });

  it('knows a refused commit from one whose answer was lost', async () => {
    const p = ports();
    const refusal = new ApiRequestError('The session is shared.', [], 409);
    p.source.commit.mockRejectedValueOnce(refusal).mockRejectedValueOnce(new Error('network'));
    expect(await run(p)).toEqual({ kind: 'stopped', error: refusal });
    expect(await run(p)).toEqual({ kind: 'unknown' });
  });
});

describe('a new file that stays here', () => {
  const kept = { ...target, leftOut: ['.env'] };

  it('is left out of everything the move is checked against, and named to the other worker', async () => {
    const p = ports();
    p.source.review.mockResolvedValue({ ...review, git: { ...review.git, leftOut: { total: 1, items: ['.env'] } } });
    await run(p, {}, kept);
    expect(p.source.review).toHaveBeenCalledWith('c1', { ...advert, leaveOut: ['.env'] });
    const check = expect.objectContaining({ leaveOut: ['.env'] });
    expect(p.transfer.exportBundle).toHaveBeenCalledWith('c1', check);
    expect(p.source.commit).toHaveBeenCalledWith('c1', link, check, state.settings);
    expect(p.destination.stage).toHaveBeenCalledWith('p9', expect.objectContaining({ leftOut: ['.env'] }));
  });

  it('stops the move when the worker overlooks the wish', async () => {
    const p = ports();
    await expect(run(p, {}, kept)).rejects.toThrow('can’t keep new files here yet');
    expect(p.transfer.exportBundle).not.toHaveBeenCalled();
  });
});

describe('askSource', () => {
  const record: MoveRecord = { ...link, sourceId: 'local', chatId: 'c1', phase: 'committing' };
  const never = vi.fn();
  it.each([
    ['this move', link, { kind: 'committed', link }],
    ['another move', { ...link, moveId: 'm2' }, { kind: 'elsewhere', link: { ...link, moveId: 'm2' } }],
  ])('names a commit of %s without cancelling anything', async (_, found, verdict) => {
    expect(await askSource({ status: async () => found, resolve: never }, record)).toEqual(verdict);
    expect(never).not.toHaveBeenCalled();
  });

  it('says cancelled only after the source ruled out a late commit', async () => {
    const resolve = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(null);
    const ask = () => askSource({ status: async () => null, resolve }, record);
    await expect(ask()).rejects.toThrow('offline');
    expect(await ask()).toEqual({ kind: 'cancelled' });
  });

  it('believes a commit that landed between the two questions', async () => {
    const source = { status: async () => null, resolve: async () => link };
    expect(await askSource(source, record)).toEqual({ kind: 'committed', link });
  });
});
