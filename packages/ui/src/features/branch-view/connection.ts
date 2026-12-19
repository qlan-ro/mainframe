import type { CloudSignalsApi } from '@qlan-ro/mainframe-client-core/api/cloud-signals';
import { decoder, type Frame } from './frames';

async function gather(peer: RTCPeerConnection) {
  const description = await peer.createOffer();
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== 'complete') {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Couldn’t reach the other worker.')), 4500);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        resolve();
      };
    });
  }
  if (!peer.localDescription) throw new Error('Connection closed.');
  return peer.localDescription.sdp;
}

function connection(api: CloudSignalsApi, viewer: string, onEnd: () => void) {
  const peer = new RTCPeerConnection({ iceServers: [] });
  const channel = peer.createDataChannel('view', { id: 0, negotiated: true, ordered: true });
  channel.binaryType = 'arraybuffer';
  let id: string | undefined;
  let ended = false;
  let until = 0;
  let tick: ReturnType<typeof setTimeout>;
  const deadline = setTimeout(stop, 14000);
  const watchdog = setInterval(() => {
    if (until && Date.now() >= until) stop();
  }, 500);
  function stop() {
    if (ended) return;
    ended = true;
    clearInterval(watchdog);
    clearTimeout(deadline);
    clearTimeout(tick);
    channel.close();
    peer.close();
    if (id) void api.close(id).catch(() => undefined);
    onEnd();
  }
  channel.onclose = channel.onerror = stop;
  peer.onconnectionstatechange = () => {
    if (['closed', 'disconnected', 'failed'].includes(peer.connectionState)) stop();
  };
  async function authorize(link: string) {
    if (ended) {
      void api.close(link).catch(() => undefined);
      return;
    }
    id = link;
    try {
      const stamp = Date.now();
      const status = await api.check(link);
      if (ended || status.viewerMembershipId !== viewer || Date.now() - stamp > 4000) return stop();
      if (!peer.remoteDescription && status.answer)
        await peer.setRemoteDescription({ type: 'answer', sdp: status.answer });
      until = stamp + 4500;
      const delay = Math.max(0, (status.answer ? 1500 : 450) - (Date.now() - stamp));
      if (!ended) tick = setTimeout(() => void authorize(link), delay);
    } catch {
      stop();
    }
  }
  return {
    peer,
    channel,
    stop,
    authorize,
    ready: () => clearTimeout(deadline),
    alive: () => !ended,
    allowed: () => !ended && Date.now() < until,
  };
}

export function follow(api: CloudSignalsApi, viewer: string, receive: (frame: Frame) => void, failed: () => void) {
  const c = connection(api, viewer, failed);
  const read = decoder((frame) => {
    c.ready();
    receive(frame);
  });
  c.channel.onmessage = (event) => {
    if (!c.allowed()) return c.stop();
    try {
      read(event.data);
    } catch {
      c.stop();
    }
  };
  void (async () => {
    const sdp = await gather(c.peer);
    if (c.alive()) await c.authorize((await api.offer(sdp)).connectionId);
  })().catch(c.stop);
  return c.stop;
}
