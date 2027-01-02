import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';

/** Counts whatever reaches one UDP and one TCP port. */
export async function listen() {
  const received = { packets: 0, connections: 0 };
  const udp = createSocket('udp4').on('message', () => received.packets++);
  udp.bind(0, '127.0.0.1');
  const tcp = createTcpServer((socket) => {
    received.connections++;
    socket.on('error', () => {}).destroy();
  }).listen(0, '127.0.0.1');
  await Promise.all([once(udp, 'listening'), once(tcp, 'listening')]);
  return {
    received,
    stun: `stun:127.0.0.1:${udp.address().port}`,
    url: `https://127.0.0.1:${tcp.address().port}/`,
    close() {
      udp.close();
      tcp.close();
    },
  };
}

const EMBEDDER = `<!doctype html><script>
  window.messages = [];
  addEventListener('message', ({ data }) => {
    if (data?.type === 'mainframe-preview-ready') window.previewReady = true;
    else messages.push(data);
  });
  async function embed(report) {
    const frame = document.createElement('iframe');
    frame.sandbox = 'allow-scripts';
    frame.src = '/page';
    frame.style = 'width: 600px; height: 400px';
    document.body.append(frame);
    await new Promise((resolve) => frame.addEventListener('load', resolve));
    if (!report) return;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => data === 'connected' && port1.postMessage(report);
    frame.contentWindow.postMessage('workspace-report', '*', [port2]);
  }
</script><body>`;

/** Serves one preview inside a page that stands in for the app. */
export async function serve({ policy, html }) {
  const server = createServer(({ url }, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    if (url === '/') return response.end(EMBEDDER);
    if (url !== '/page') return response.writeHead(404).end();
    if (policy) response.setHeader('content-security-policy', policy);
    response.end(html);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
