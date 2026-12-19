import { cloudRequester, type CloudTransport } from './cloud';

type Connection = { connectionId: string };
type PendingOffer = Connection & { viewerMembershipId: string; sdp: string };
type ConnectionStatus = { viewerMembershipId: string; answer: string | null };

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

function description(sdp: string) {
  const lines = typeof sdp === 'string' && sdp.length <= 16 * 1024 ? sdp.split(/\r?\n/) : [];
  const media = lines.filter((line) => line.startsWith('m='));
  if (
    lines[0] !== 'v=0' ||
    media.length !== 1 ||
    !/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0] ?? '')
  ) {
    throw new Error('Expected a WebRTC data channel.');
  }
  return { sdp };
}

export function createCloudSignalsApi(transport: CloudTransport, projectId: string, shareId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${key(projectId)}/shares/${key(shareId)}/signals`;
  const link = (connectionId: string) => `${base}/${key(connectionId)}`;
  return {
    offer: (sdp: string) => request<Connection>(base, 'POST', description(sdp)),
    pending: () => request<PendingOffer[]>(base),
    answer: (connectionId: string, sdp: string) => request<null>(link(connectionId), 'PUT', description(sdp)),
    check: (connectionId: string) => request<ConnectionStatus>(link(connectionId)),
    close: (connectionId: string) => request<null>(link(connectionId), 'DELETE'),
  };
}

export type CloudSignalsApi = ReturnType<typeof createCloudSignalsApi>;
