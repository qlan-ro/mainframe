import { Buffer } from 'node:buffer';
import { request as httpRequest } from 'node:http';

/** A connected WebSocket as text-frame callbacks. Uses Node's built-in client only. */
export function openSocket(url, { headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`WebSocket ${redact(url)} did not open within ${timeoutMs} ms`));
    }, timeoutMs);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      clearTimeout(timer);
      resolve(wrap(socket));
    };
    socket.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`WebSocket ${redact(url)} failed to open`));
    };
  });
}

function wrap(socket) {
  const listeners = { message: [], close: [] };
  socket.onmessage = (event) => {
    const binary = typeof event.data !== 'string';
    for (const listener of listeners.message) listener(binary ? { binary: true } : { text: event.data });
  };
  socket.onclose = (event) => {
    for (const listener of listeners.close) listener({ code: event.code });
  };
  return {
    send: (text) => socket.send(text),
    onMessage: (listener) => listeners.message.push(listener),
    onClose: (listener) => listeners.close.push(listener),
    close: () => socket.close(),
    get open() {
      return socket.readyState === WebSocket.OPEN;
    },
  };
}

/**
 * Sends a WebSocket upgrade request and reports the HTTP status the server
 * answered with, then drops the connection. 101 means the upgrade was accepted.
 */
export function probeUpgrade(url, { headers = {}, timeoutMs = 5000 } = {}) {
  const target = new URL(url.replace(/^ws/, 'http'));
  return new Promise((resolve, reject) => {
    const req = httpRequest(target, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': Buffer.from('acp-conformance!').toString('base64'),
        ...headers,
      },
      timeout: timeoutMs,
    });
    req.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    req.on('response', (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on('timeout', () => req.destroy(new Error(`upgrade probe ${redact(url)} timed out`)));
    req.on('error', reject);
    req.end();
  });
}

/** The URL with any token query value hidden, for messages and reports. */
export function redact(url) {
  return String(url).replace(/([?&]token=)[^&]*/g, '$1<redacted>');
}
