/**
 * Two loopback servers: a stand-in for GitHub sign-in, and a TLS front that routes the hostnames of project workspaces
 * and shared bots the way an operator's proxy does. It also serves the sample repository. Only a debug Cloud built with `stub-sign-in` takes this GitHub.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { connect } from 'node:net';
import path from 'node:path';
import { serveGit } from './git-host.mjs';
import { PEOPLE, PORTS, RUN, WORKER_DOMAIN } from './setup.mjs';

const codes = new Map();
const tokens = new Map();
const secret = () => randomBytes(20).toString('hex');

function send(response, status, body, type = 'application/json') {
  response.writeHead(status, { 'Content-Type': type });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function begin(response) {
  const digits = randomBytes(4).toString('hex').toUpperCase();
  const code = `${digits.slice(0, 4)}-${digits.slice(4)}`;
  const device = secret();
  codes.set(device, { code, person: undefined });
  send(response, 200, {
    device_code: device,
    user_code: code,
    verification_uri: 'https://github.com/login/device',
    interval: 1,
    expires_in: 900,
  });
}

function exchange(form, response) {
  const challenge = codes.get(form.get('device_code'));
  if (!challenge) return send(response, 400, { error: 'expired_token' });
  if (!challenge.person) return send(response, 200, { error: 'authorization_pending' });
  codes.delete(form.get('device_code'));
  const token = secret();
  tokens.set(token, challenge.person);
  send(response, 200, { access_token: token, token_type: 'bearer' });
}

function approve(form, response) {
  const challenge = [...codes.values()].find(({ code }) => code === form.get('user_code')?.trim().toUpperCase());
  const person = PEOPLE.find(({ key }) => key === form.get('person'));
  if (!challenge || !person) return send(response, 400, 'Unknown code', 'text/plain');
  challenge.person = person;
  send(response, 200, `<h1>Signed in as ${person.name}</h1>`, 'text/html');
}

const page = `<title>Stub sign-in</title><h1>Stub sign-in</h1><form method="post"><input name="user_code" placeholder="Code">
${PEOPLE.map(({ key, name }) => `<button name="person" value="${key}">${name}</button>`).join('')}</form>`;

function profile(request, response) {
  const person = tokens.get(request.headers.authorization?.replace('Bearer ', ''));
  if (!person) return send(response, 401, { message: 'Bad credentials' });
  send(response, 200, { id: person.githubId, login: person.login, name: person.name });
}

async function github(request, response) {
  let body = '';
  for await (const chunk of request) body += chunk;
  const form = new URLSearchParams(body);
  const route = `${request.method} ${new URL(request.url, 'http://stub').pathname}`;
  if (route === 'POST /login/device/code') return begin(response);
  if (route === 'POST /login/oauth/access_token') return exchange(form, response);
  if (route === 'POST /login/device') return approve(form, response);
  if (route === 'GET /login/device') return send(response, 200, page, 'text/html');
  if (route === 'GET /user') return profile(request, response);
  send(response, 404, { message: 'Not found' });
}

/** `routes.json` is written by `sync`: host label to port. A bot's host serves its own routes and nothing else. */
function portFor({ headers, url }) {
  const host = headers.host?.split(':')[0] ?? '';
  if (host === 'github.com') return PORTS.github;
  if (!host.endsWith(`.${WORKER_DOMAIN}`)) return undefined;
  const label = host.slice(0, -WORKER_DOMAIN.length - 1);
  if (label.startsWith('bot-') && !url.startsWith('/shared-bot/')) return undefined;
  const file = path.join(RUN, 'routes.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8'))[label] : undefined;
}

function forward(request, response) {
  if (serveGit(request, response)) return;
  const port = portFor(request);
  if (!port) return send(response, 404, { error: 'Unknown host' });
  const { method, headers, url } = request;
  const upstream = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (answer) => {
    response.writeHead(answer.statusCode, answer.headers);
    answer.pipe(response);
  });
  upstream.on('error', () => response.headersSent || send(response, 502, { error: 'Worker offline' }));
  response.on('close', () => upstream.destroy());
  request.pipe(upstream);
}

function tunnel(request, socket, head) {
  const port = portFor(request);
  if (!port) return socket.destroy();
  const upstream = connect(port, '127.0.0.1', () => {
    const { rawHeaders: raw } = request;
    const lines = raw.flatMap((name, i) => (i % 2 ? [] : [`${name}: ${raw[i + 1]}`]));
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
    upstream.write(head);
    upstream.pipe(socket).pipe(upstream);
  });
  for (const side of [upstream, socket]) {
    side.on('error', () => undefined);
    side.on('close', () => (side === upstream ? socket : upstream).destroy());
  }
}

const pem = (name) => readFileSync(path.join(RUN, name));
http.createServer(github).listen(PORTS.github, '127.0.0.1');
https
  .createServer({ key: pem('tls.key'), cert: pem('tls.crt') }, forward)
  .on('upgrade', tunnel)
  .listen(PORTS.tls, '127.0.0.1');
