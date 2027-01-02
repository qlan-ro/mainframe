import {
  CloudError,
  cloudRequester,
  type CloudRequest,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudAuthApi, type CloudGrant } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { ensureLive, requestJson } from './https';

const EARLY = 30_000;

type Access = { token: string; expiresAt: number };
type Hooks = { rotated: (refreshToken: string) => Promise<unknown>; ended: () => void };

export function send(origin: string, { method, path, body }: CloudRequest, token?: string, signal?: AbortSignal) {
  const url = new URL(path, origin);
  if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw new Error('Invalid Cloud request.');
  return requestJson(url.href, { method, token, body }, signal);
}

export function anonymousAuth(origin: string, signal?: AbortSignal) {
  return createCloudAuthApi((request) => send(origin, request, undefined, signal));
}

export function accessFrom({ accessToken, expiresIn }: CloudGrant): Access {
  if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error('Sign-in expired.');
  return { token: accessToken, expiresAt: Date.now() + expiresIn * 1000 };
}

/**
 * One device's Cloud session. Access is renewed when a request needs it, one renewal at a time: Cloud ends
 * the session when a spent refresh token is used again.
 */
export class CloudSession {
  private readonly controller = new AbortController();
  private renewing: Promise<string> | undefined;

  constructor(
    private readonly origin: string,
    private refreshToken: string,
    private readonly hooks: Hooks,
    private access?: Access,
  ) {}

  get signal() {
    return this.controller.signal;
  }

  readonly transport: CloudTransport = async (request) => {
    // Tickets are handed back while the session closes, so a release never waits for or needs a live one.
    if (request.method === 'POST' && request.path.endsWith('/access/release'))
      return send(this.origin, request, this.access?.token);
    ensureLive(this.signal);
    const reply = await this.authorized(request, this.signal);
    ensureLive(this.signal);
    if (reply.status === 401) this.hooks.ended();
    return reply;
  };

  /** Ends the session on this phone at once. Requests in flight are dropped. */
  close() {
    this.controller.abort();
  }

  /** Tells Cloud the session is over. Works after `close`. */
  revoke(everywhere = false) {
    const path = everywhere ? '/v1/auth/sign-out-everywhere' : '/v1/auth/sign-out';
    return cloudRequester((request) => this.authorized(request))<null>(path, 'POST');
  }

  private async authorized(request: CloudRequest, signal?: AbortSignal) {
    const token = await this.token();
    const reply = await send(this.origin, request, token, signal);
    if (reply.status !== 401) return reply;
    return send(this.origin, request, await this.token(token), signal);
  }

  private async token(rejected?: string) {
    const { access } = this;
    if (access && access.token !== rejected && access.expiresAt - EARLY > Date.now()) return access.token;
    this.renewing ??= this.renew().finally(() => (this.renewing = undefined));
    return this.renewing;
  }

  private grant() {
    const auth = anonymousAuth(this.origin);
    return auth.refresh(this.refreshToken).catch((error: unknown) => {
      if (this.signal.aborted) throw error;
      if (error instanceof CloudError && (error.status >= 300 || error.code !== 'invalid_response')) throw error;
      return auth.refresh(this.refreshToken);
    });
  }

  private async renew() {
    try {
      const grant = await this.grant();
      this.access = accessFrom(grant);
      this.refreshToken = grant.refreshToken;
      if (!this.signal.aborted) await this.hooks.rotated(grant.refreshToken);
      return this.access.token;
    } catch (error) {
      if (error instanceof CloudError && error.status === 401 && !this.signal.aborted) this.hooks.ended();
      throw error;
    }
  }
}
