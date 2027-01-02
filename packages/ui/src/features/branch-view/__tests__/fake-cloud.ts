import type { CloudRequest, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { UnverifiedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { makeFrame, makeShare, MEMBERS } from '../../shared-sessions/__tests__/fixtures';

type Stored = CloudShare & { requestId?: string; revoked?: boolean };
type Patch = Pick<CloudShare, 'audience' | 'membershipIds' | 'revision'>;

const ok = (data: unknown) => ({ status: 200, body: { data } });
const refused = (status: number, code: string, error: string) => ({ status, body: { code, error } });
const gone = refused(404, 'share_not_found', 'This share is unavailable.');

/** Cloud's sharing rules, and the worker route that publishes a session, for one signed-in owner. */
export function fakeCloud(existing: Stored[] = []) {
  const shares: Stored[] = [...existing];
  const requests: CloudRequest[] = [];
  const worker = {
    offline: false,
    published: [] as string[],
    stopped: [] as string[],
    waiting: [] as UnverifiedPeer[],
    refusals: [] as number[],
    reading: 0,
    /** What the worker would list the session under; null while it has only a placeholder. */
    title: 'Launch copy' as string | null,
  };
  let down = false;

  function create({ requestId, ...input }: Stored) {
    const known = shares.find((share) => share.requestId === requestId);
    if (known?.revoked) return refused(409, 'share_revoked', 'This share has ended.');
    const share = known ?? makeShare({ membershipIds: undefined, ...input, id: `share-${shares.length + 1}` });
    if (!known) shares.push({ ...share, requestId });
    return ok(share);
  }

  function change(share: Stored, patch: Patch) {
    if (patch.revision !== share.revision) return refused(409, 'stale_revision', 'The audience changed.');
    Object.assign(share, { ...patch, revision: share.revision + 1 });
    return ok({ ...share });
  }

  const transport: CloudTransport = async (request) => {
    requests.push(request);
    const { method, path, body } = request;
    if (down) throw new TypeError('Failed to fetch');
    if (path.endsWith('/members')) return ok(MEMBERS);
    if (path.endsWith('/source')) return ok({ ticket: 't'.repeat(43) });
    if (path.endsWith('/shares'))
      return method === 'POST' ? create(body as Stored) : ok(shares.filter((s) => !s.revoked).map((s) => ({ ...s })));
    const share = shares.find((s) => path.endsWith(`/${s.id}`) && !s.revoked);
    if (!share) return gone;
    if (method === 'PATCH') return change(share, body as Patch);
    share.revoked = true;
    return ok(null);
  };

  function sharing() {
    const sourceId = worker.published[worker.published.length - 1];
    if (!sourceId) return { state: 'none', checked: true };
    const share = shares.find((s) => s.sourceId === sourceId && !s.revoked);
    const { id: shareId, audience, membershipIds, revision } = share ?? {};
    return share
      ? { state: 'live', sourceId, share: { shareId, audience, membershipIds, revision }, checked: !down }
      : { state: 'stopped', sourceId, checked: true };
  }

  async function fetchWorker(url: string, init?: RequestInit) {
    if (url.endsWith('/api/relay/unverified')) return Response.json({ success: true, data: worker.waiting });
    if (url.endsWith('/api/relay/trust')) {
      const { publicKey } = JSON.parse(String(init?.body)) as UnverifiedPeer;
      worker.waiting = worker.waiting.filter((peer) => peer.publicKey !== publicKey);
      return Response.json({ success: true, data: null });
    }
    const view = /\/shared-views\/([^/]+)$/.exec(url)?.[1];
    if (view && init?.method === 'DELETE') {
      worker.stopped.push(view);
      return Response.json({ success: true, data: true });
    }
    if (!url.includes('/branch-sources/')) return Response.json({ success: true, data: null });
    if (worker.offline && url.endsWith('/status')) throw new TypeError('Failed to fetch');
    if (url.endsWith('/status')) return Response.json({ success: true, data: sharing() });
    if (url.endsWith('/title')) return Response.json({ success: true, data: { title: worker.title } });
    if (init?.method !== 'POST')
      return Response.json({ success: true, data: makeFrame({ revision: `rev-${++worker.reading}` }) });
    const status = worker.refusals.shift();
    if (status) return Response.json({ success: false, error: 'Couldn’t verify this share.' }, { status });
    worker.published.push((JSON.parse(String(init.body)) as { sourceId: string }).sourceId);
    return Response.json({ success: true, data: null });
  }

  return { shares, requests, worker, transport, fetchWorker, setDown: (value: boolean) => (down = value) };
}

export function delayStatus(cloud: ReturnType<typeof fakeCloud>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchWorker = cloud.fetchWorker;
  cloud.fetchWorker = async (url, init) => {
    if (url.endsWith('/status')) await gate;
    return fetchWorker(url, init);
  };
  return release;
}
