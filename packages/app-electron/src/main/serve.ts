import { protocol, type Session } from 'electron';
import { readFile } from 'node:fs/promises';
import { SCHEME } from './address';
import { contentPolicy, fileFor, headersFor } from './bundle';

/** Before the app is ready. */
export function registerScheme(): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, codeCache: true };
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges }]);
}

/** In the window's own session only, so that no other page can load the app. */
export function serveApp(session: Session, root: string, port: number): void {
  const policy = contentPolicy(port, __WORKER_DOMAIN__);
  session.protocol.handle(SCHEME, async ({ method, url }) => {
    const file = method === 'GET' ? fileFor(root, url) : null;
    const body = file && (await readFile(file).catch(() => null));
    if (!file || !body) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(body), { headers: headersFor(url, file, policy) });
  });
}

/** The same variable the UI build reads to address project workspaces. */
declare const __WORKER_DOMAIN__: string;
