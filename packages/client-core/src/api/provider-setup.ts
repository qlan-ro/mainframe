import type { LocalProviderStatus, WorkerProvider } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>;

/**
 * Claude Code and Codex on the daemon's own computer. Everything but `list` needs the app's token as the client's
 * bearer token (`local_provider_setup_token` in `mainframe-runtime`), so an HTTP client made like voice's. A step runs
 * in the background: its progress arrives as `provider.setup.updated`.
 */
export function createProviderSetupApi(http: Http) {
  const base = () => `${http.apiBase()}/api/provider-setup`;
  const step = (method: 'POST' | 'DELETE', provider: WorkerProvider, name: string) =>
    http.request<LocalProviderStatus>(method, `${base()}/${provider}/${name}`);
  return {
    list: () => http.request<LocalProviderStatus[]>('GET', base()),
    install: (provider: WorkerProvider) => step('POST', provider, 'install'),
    signIn: (provider: WorkerProvider) => step('POST', provider, 'sign-in'),
    cancelSignIn: (provider: WorkerProvider) => step('DELETE', provider, 'sign-in'),
  };
}
