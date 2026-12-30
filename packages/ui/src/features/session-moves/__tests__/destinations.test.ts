import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const THIS_MAC = 'a'.repeat(32);
const SERVER = 'b'.repeat(32);
const remotes = [
  { id: 'old-pairing', label: 'Server (old)' },
  { id: 'new-pairing', label: 'Server' },
];
const answers: Record<string, string | number> = {
  'http://local': THIS_MAC,
  'http://old-pairing': 401,
  'http://new-pairing': SERVER,
};

vi.mock('../../daemon/use-daemon-registry', () => ({
  peekRemoteDaemons: () => remotes,
  daemonTarget: async (id: string) => ({
    id,
    kind: id === 'local' ? 'local' : 'remote',
    label: id,
    baseUrl: `http://${id}`,
    token: id === 'local' ? undefined : 'token',
  }),
}));

const { connectDestination, linkDestination } = await import('../destinations');
const { openContinuation } = await import('../open-continuation');
const respond = async (url: string) => {
  const answer = answers[new URL(url).origin];
  if (typeof answer === 'number') return Response.json({ success: false, error: 'Unauthorized' }, { status: answer });
  return Response.json({ success: true, data: { id: answer } });
};
const fetch = vi.fn(respond);

describe('move link destinations', () => {
  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetch.mockReset().mockImplementation(respond);
  });

  it('stores a personal destination by its own id, not this desktop’s pairing id', async () => {
    const client = await connectDestination({ id: 'local', label: 'This Mac' });
    expect(client.linkId).toBe(`worker:${THIS_MAC}`);
    expect(fetch).toHaveBeenCalledWith('http://local/api/projects/continuation-worker-id', expect.anything());
  });

  it('finds the worker on another desktop or after re-pairing, never This Mac by default', async () => {
    await expect(linkDestination(`worker:${SERVER}`, 'p1')).resolves.toEqual({ id: 'new-pairing', label: 'Server' });
  });

  it.each([
    ['a worker no live pairing answers for', `worker:${'c'.repeat(32)}`, /Pair the worker that holds this session/],
    ['a legacy This Mac link', 'local', /saved before Mainframe could tell which worker holds it/],
    ['a legacy pairing id link', 'new-pairing', /saved before Mainframe could tell which worker holds it/],
  ])('refuses %s instead of guessing', async (_case, workerId, refusal) => {
    await expect(linkDestination(workerId, 'p1')).rejects.toThrow(refusal);
  });

  it('says a worker it knows is offline instead of asking to pair it', async () => {
    await linkDestination(`worker:${SERVER}`, 'p1');
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('http://new-pairing')) throw new TypeError('Failed to fetch');
      return fetch(url);
    });
    await expect(linkDestination(`worker:${SERVER}`, 'p1')).rejects.toThrow('Server is offline or unreachable.');
    await expect(linkDestination(`worker:${'c'.repeat(32)}`, 'p1')).rejects.toThrow(/^Server didn’t answer/);
  });

  it.each([404, 405])('asks to update a worker without the identity route (HTTP %i)', async (status) => {
    vi.stubGlobal('fetch', async () => new Response(null, { status }));
    await expect(connectDestination({ id: 'new-pairing', label: 'Server' })).rejects.toThrow(
      'Update Server to move sessions to it.',
    );
    // It did answer, so a search for another worker's chat doesn't call it silent.
    await expect(linkDestination(`worker:${'c'.repeat(32)}`, 'p1')).rejects.toThrow(/^Pair the worker/);
  });

  it('refuses a legacy link without asking any worker', async () => {
    await expect(linkDestination('local', 'p1')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('refreshes the file review if the destination returns to the original checkout before confirmation', async () => {
  const link = { workerId: 'worker:' + THIS_MAC, projectId: 'p', moveId: 'm', fingerprint: 'original' };
  const git = { manifest: { fingerprint: 'original' } };
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/activate')) return Response.json({ success: false, error: 'Changed' }, { status: 409 });
    if (url.endsWith('/review')) return Response.json({ success: true, data: { git, path: '/project' } });
    return fetch(url);
  });
  try {
    await expect(openContinuation(link, { id: 'c', projectId: 'p' }, vi.fn(), 'edited')).rejects.toMatchObject({
      changedAgain: true,
      review: { git },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
