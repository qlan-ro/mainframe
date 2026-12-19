import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { MoveLink, MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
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
  git: { manifest, commits: empty, staged: empty, unstaged: empty, ignored: empty, branch: 'main', payloadBytes: 1024 },
};
const advert = { objectFormat: 'sha1', tips: [] };
const chat = { id: 'dest-chat' } as Chat;
const target = {
  sourceId: 'local',
  chatId: 'c1',
  workerId: 'studio',
  projectId: 'p9',
  adapterId: 'claude',
  title: 'T',
};

function ports() {
  const links = new Map<string, MoveLink>();
  const source = {
    status: vi.fn(async () => links.get('c1') ?? null),
    review: vi.fn(async () => review),
    export: vi.fn(async () => ({ manifest, bundle: 'b64' })),
    commit: vi.fn(async (_: string, link: MoveLink) => (links.set('c1', link), link)),
  };
  const destination = {
    advertise: vi.fn(async () => advert),
    stage: vi.fn(async (_: string, body: { moveId: string }) => ({ moveId: body.moveId, fingerprint: 'fp-1' })),
    activate: vi.fn(async (_projectId: string, _receipt: unknown) => chat),
    discard: vi.fn(async () => true),
  };
  const saved = new Map<string, MoveRecord>();
  const recovery = { save: (r: MoveRecord) => saved.set(r.moveId, r), drop: (id: string) => saved.delete(id) };
  return { source, destination, recovery, saved, links };
}

async function run(p: ReturnType<typeof ports>, over: Partial<RunMove> = {}) {
  const plan = await planMove(target, rows, p.source, p.destination);
  return runMove({ plan, ...p, current: () => rows, cancelled: () => false, ...over });
}

describe('runMove', () => {
  it('stages the reviewed rows, commits once and activates with only the receipt', async () => {
    const p = ports();
    const outcome = await run(p);
    expect(outcome).toMatchObject({ kind: 'moved', chat });
    const staged = p.destination.stage.mock.calls[0]![1] as { rows: PrivateForkRow[]; moveId: string };
    expect(staged.rows).toEqual(rows);
    expect(p.source.review).toHaveBeenCalledWith('c1', advert);
    expect(p.destination.activate).toHaveBeenCalledWith('p9', { moveId: staged.moveId, fingerprint: 'fp-1' });
    expect(p.destination.discard).not.toHaveBeenCalled();
    expect(p.saved.size).toBe(0);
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
    expect(p.destination.discard).toHaveBeenCalledTimes(p.destination.stage.mock.calls.length);
    expect(p.saved.size).toBe(0);
  });

  it.each([
    ['before transfer', 0],
    ['after staging', 1],
  ])('refuses a conversation changed %s and never commits', async (_, after) => {
    const p = ports();
    let reads = 0;
    const changed = [...rows, { role: 'user' as const, text: 'one more', complete: true }];
    const result = run(p, { current: () => (reads++ < after ? rows : changed) });
    await expect(result).rejects.toBeInstanceOf(MoveRefused);
    expect(p.source.commit).not.toHaveBeenCalled();
    expect(p.destination.discard).toHaveBeenCalledTimes(p.destination.stage.mock.calls.length);
  });

  it('refuses an export whose Git changes no longer match the review', async () => {
    const p = ports();
    p.source.export.mockResolvedValue({ manifest: { ...manifest, fingerprint: 'fp-2' }, bundle: 'b' });
    await expect(run(p)).rejects.toBeInstanceOf(MoveRefused);
    expect(p.destination.stage).not.toHaveBeenCalled();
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

it('stops before export if there are files the user cannot inspect in the review', async () => {
  const p = ports();
  const partial = { total: 201, items: [{ path: 'report.md', kind: 'added' as const }] };
  p.source.review.mockResolvedValue({ ...review, git: { ...review.git, unstaged: partial } });
  await expect(run(p)).rejects.toThrow(/review/i);
  expect(p.saved.size).toBe(0);
  expect(p.links.size).toBe(0);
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
