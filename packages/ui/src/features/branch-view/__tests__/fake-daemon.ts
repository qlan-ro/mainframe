import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { CloudShareDetail } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { JAMES, makeDetail, MEMBERS } from '../../shared-sessions/__tests__/fixtures';
import type { Frame } from '../frames';

export const RELAY_PORT = 38001;
const RELAY = `http://127.0.0.1:${RELAY_PORT}/api/relay/`;
const KEY = 'viewer-key';
export const CODE = Array.from({ length: 12 }, (_, i) => String(10000 + i * 1111)).join(' ');
const json = (data: unknown) => Response.json({ success: true, data });

/** The grant Cloud gives a viewer: an encrypted connection that only the two named devices can open. */
export function relayGrant(share: CloudShareDetail) {
  const viewer = { userId: 'acc-olivia', membershipId: share.viewerMembershipId, publicKey: KEY };
  const owner = { userId: JAMES.id, membershipId: share.ownerId, publicKey: 'owner-key' };
  const { projectId, sourceId } = share;
  const revision = String(share.revision);
  const binding = { kind: 'share', projectId, resourceId: share.id, sourceId, revision, owner, viewer };
  return { ticket: 'single-use', connectionId: 'pair', binding };
}

/** The viewer's own daemon, which decrypts the relay's stream, and Cloud's side of opening it. */
export function fakeDaemon(share = makeDetail()) {
  const grant = relayGrant(share);
  const opened: unknown[] = [];
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let refusal: RelayRefusal['reason'] | undefined;
  const trusted: unknown[] = [];

  function view(init: RequestInit | undefined) {
    if (refusal) return Response.json({ success: false, error: 'Refused.', ...refusalOf(refusal) }, { status: 409 });
    opened.push(JSON.parse(String(init?.body)));
    const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });
    return new Response(body);
  }

  const refusalOf = (reason: RelayRefusal['reason']) => ({ reason, code: CODE, peer: grant.binding.owner });

  return {
    opened,
    grant,
    trusted,
    refuse: (reason: RelayRefusal['reason'] | undefined) => (refusal = reason),
    connected: () => stream !== undefined,
    send: (frame: Frame) => stream!.enqueue(new TextEncoder().encode(JSON.stringify(frame) + '\n')),
    drop() {
      stream?.close();
      stream = undefined;
    },
    /** Answers the relay routes; undefined leaves the request to the caller. */
    fetch(url: string, init?: RequestInit) {
      if (url === RELAY + 'device') return json({ publicKey: KEY });
      if (url === RELAY + 'trust') {
        trusted.push(JSON.parse(String(init?.body)));
        refusal = undefined;
        return json(null);
      }
      return url === RELAY + 'view' ? view(init) : undefined;
    },
    transport: (async ({ path }) => {
      if (path.endsWith('/relay')) return { status: 200, body: { data: grant } };
      const data = path.endsWith('/members') ? MEMBERS : path.endsWith('/shares') ? [share] : share;
      return { status: 200, body: { data } };
    }) satisfies CloudTransport,
  };
}
