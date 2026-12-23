/** Serves the sample repository over https, because a clone or a hand-off between workers takes only https and ssh. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { gitEnv, homeOf, RUN } from './setup.mjs';

const PREFIX = '/git/';

function environment({ method, headers, url }) {
  const { pathname, search } = new URL(url, 'https://localhost');
  return {
    ...gitEnv(homeOf('seed')),
    GIT_PROJECT_ROOT: path.join(RUN, 'origin'),
    GIT_HTTP_EXPORT_ALL: '1',
    REMOTE_USER: 'member',
    REQUEST_METHOD: method,
    PATH_INFO: pathname.slice(PREFIX.length - 1),
    QUERY_STRING: search.slice(1),
    CONTENT_TYPE: headers['content-type'] ?? '',
    HTTP_CONTENT_ENCODING: headers['content-encoding'] ?? '',
    HTTP_GIT_PROTOCOL: headers['git-protocol'] ?? '',
  };
}

/** Git's own CGI program answers: headers, an empty line, then the body. */
function answer(request, response) {
  const backend = spawn('/usr/bin/git', ['http-backend'], {
    env: environment(request),
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  backend.stdin.on('error', () => undefined);
  request.pipe(backend.stdin);
  let head = Buffer.alloc(0);
  backend.stdout.on('data', function read(chunk) {
    head = Buffer.concat([head, chunk]);
    const end = head.indexOf('\r\n\r\n');
    if (end < 0) return;
    backend.stdout.off('data', read);
    const headers = head
      .subarray(0, end)
      .toString()
      .split('\r\n')
      .map((line) => line.split(/:\s*/, 2));
    const status = headers.find(([name]) => name === 'Status')?.[1] ?? '200';
    response.writeHead(Number.parseInt(status, 10), Object.fromEntries(headers.filter(([name]) => name !== 'Status')));
    response.write(head.subarray(end + 4));
    backend.stdout.pipe(response);
  });
  response.on('close', () => backend.kill());
}

/** True when the request was for a repository. */
export function serveGit(request, response) {
  if (!request.headers.host?.startsWith('localhost:') || !request.url.startsWith(PREFIX)) return false;
  answer(request, response);
  return true;
}
