// A loopback HTTP + WebSocket server for self-tests only: RFC 6455 text
// frames, the Mainframe-style upgrade auth rule, the two pairing routes and
// project registration.

import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function encodeFrame(opcode, payload) {
  const body = Buffer.from(payload);
  const length = body.length;
  const header = length < 126 ? Buffer.from([0x80 | opcode, length]) : Buffer.alloc(length < 65536 ? 4 : 10);
  if (length >= 126 && length < 65536) {
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else if (length >= 65536) {
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, body]);
}

/** Splits complete client frames off `buffer`; returns `[frames, rest]`. */
function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (buffer.length - offset >= 2) {
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (buffer.length < cursor + 2) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      if (buffer.length < cursor + 8) break;
      length = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }
    if (buffer.length < cursor + 4 + length) break;
    const mask = buffer.subarray(cursor, cursor + 4);
    const payload = Buffer.from(buffer.subarray(cursor + 4, cursor + 4 + length));
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    frames.push({ opcode, payload });
    offset = cursor + 4 + length;
  }
  return [frames, buffer.subarray(offset)];
}

function socketConnection(socket) {
  const listeners = { message: [], close: [] };
  let buffer = Buffer.alloc(0);
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    listeners.close.forEach((listener) => listener());
  };
  socket.on('data', (chunk) => {
    let frames;
    [frames, buffer] = decodeFrames(Buffer.concat([buffer, chunk]));
    for (const { opcode, payload } of frames) {
      if (opcode === 1) listeners.message.forEach((listener) => listener(payload.toString('utf8')));
      if (opcode === 9) socket.write(encodeFrame(10, payload));
      if (opcode === 8) {
        if (!closed) socket.end(encodeFrame(8, payload));
        finish();
      }
    }
  });
  socket.on('close', finish);
  socket.on('error', finish);
  return {
    send: (text) => !closed && socket.write(encodeFrame(1, text)),
    sendBinary: (bytes) => !closed && socket.write(encodeFrame(2, bytes)),
    onMessage: (listener) => listeners.message.push(listener),
    onClose: (listener) => listeners.close.push(listener),
    close: () => socket.end(encodeFrame(8, Buffer.alloc(0))),
  };
}

function reject(socket, status, text) {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
}

function effectiveIp(req) {
  const peer = req.socket.remoteAddress;
  if (!LOOPBACK.has(peer)) return peer;
  const hops = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  return [...hops].reverse().find((hop) => !LOOPBACK.has(hop)) ?? peer;
}

function json(res, body) {
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: true, data: body }));
}

function readJsonBody(req, then) {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => then(JSON.parse(body)));
}

/** Starts the server; `onConnection(conn)` receives each accepted ACP socket, `onProject(path)` each registration. */
export function startWsServer({ profile, onConnection, onProject = () => {}, port = 0 }) {
  const tokens = new Set();
  const codes = new Set();
  const sockets = new Set();
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/auth/pair') {
      const code = randomBytes(3).toString('hex');
      codes.add(code);
      return json(res, { pairingCode: code });
    }
    if (req.method === 'POST' && req.url === '/api/auth/confirm') {
      return readJsonBody(req, ({ pairingCode }) => {
        if (!codes.delete(pairingCode)) return res.writeHead(401).end();
        const token = randomBytes(16).toString('hex');
        tokens.add(token);
        return json(res, { token, deviceId: 'mobile-fixture' });
      });
    }
    if (req.method === 'POST' && req.url === '/api/projects') {
      return readJsonBody(req, ({ path }) => {
        onProject(path);
        json(res, { id: `proj_${randomBytes(3).toString('hex')}`, path });
      });
    }
    return res.writeHead(404).end();
  });
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    const url = new URL(req.url, 'http://127.0.0.1');
    const remote = !LOOPBACK.has(effectiveIp(req));
    if (remote && !tokens.has(url.searchParams.get('token'))) return reject(socket, 401, 'Unauthorized');
    if (url.pathname !== `/acp/${profile}`) return reject(socket, 404, 'Not Found');
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}${GUID}`).digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    return onConnection(socketConnection(socket));
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: bound } = server.address();
      const close = () => {
        sockets.forEach((socket) => socket.destroy());
        return new Promise((done) => server.close(done));
      };
      resolve({ port: bound, close });
    });
  });
}
