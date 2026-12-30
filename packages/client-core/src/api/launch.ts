/**
 * Launch REST client for the daemon API.
 *
 * Wraps the live launch endpoints:
 *   GET  /api/projects/:id/launch/status   → LaunchStatusData
 *   GET  /api/projects/:id/launch/configs  → LaunchConfiguration[]
 *   POST /api/projects/:id/launch/:name/start
 *   POST /api/projects/:id/launch/:name/stop
 *
 * Uses WS4 `request`/`requestEmpty` helpers (ApiResponse<T> envelope aware).
 * Port is passed dynamically — never hard-coded.
 */
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import { normalizeGitScope, type GitScope } from './git-types';

export interface TerminalInput {
  run: string;
  data?: string;
  size?: [number, number];
}

export interface LaunchOutputEntry {
  stream: 'stdout' | 'stderr';
  data: string;
}
export interface LaunchStatusData {
  statuses: Record<string, string>;
  tunnelUrls: Record<string, string>;
  /** The port of the page each running launch printed the address of. */
  pages?: Record<string, number>;
  effectivePath: string;
  /**
   * Recent stdout/stderr per config name, kept by the daemon independent of
   * live WS delivery (see LaunchManager.getOutputBuffer). Optional so older
   * daemon builds without this field still parse — treat a missing entry the
   * same as an empty buffer.
   */
  outputBuffer?: Record<string, LaunchOutputEntry[]>;
}

export function createLaunchApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  function scopeParam(scope?: string | GitScope, unsentSession = false): string {
    const { chatId, folder } = normalizeGitScope(scope);
    const params = [
      ...(unsentSession ? ['unsentSession=true'] : chatId ? [`chatId=${encodeURIComponent(chatId)}`] : []),
      ...(folder !== undefined ? [`folder=${encodeURIComponent(folder)}`] : []),
    ];
    return params.length > 0 ? `?${params.join('&')}` : '';
  }

  function projLaunch(port: number, projectId: string): string {
    return `${http.apiBase(port)}/api/projects/${projectId}/launch`;
  }

  function fetchLaunchStatuses(port: number, projectId: string, scope?: string | GitScope): Promise<LaunchStatusData> {
    return http.request<LaunchStatusData>('GET', `${projLaunch(port, projectId)}/status${scopeParam(scope)}`);
  }

  function fetchLaunchConfigs(
    port: number,
    projectId: string,
    scope?: string | GitScope,
  ): Promise<LaunchConfiguration[]> {
    return http.request<LaunchConfiguration[]>('GET', `${projLaunch(port, projectId)}/configs${scopeParam(scope)}`);
  }

  /** `unsentSession`: no saved chat speaks for the caller, so its server outlives the folder's last saved chat. */
  function startLaunchConfig(
    port: number,
    projectId: string,
    name: string,
    scope?: string | GitScope,
    unsentSession = false,
  ): Promise<void> {
    const query = scopeParam(scope, unsentSession);
    return http.requestEmpty('POST', `${projLaunch(port, projectId)}/${encodeURIComponent(name)}/start${query}`);
  }

  function stopLaunchConfig(port: number, projectId: string, name: string, scope?: string | GitScope): Promise<void> {
    return http.requestEmpty(
      'POST',
      `${projLaunch(port, projectId)}/${encodeURIComponent(name)}/stop${scopeParam(scope)}`,
    );
  }

  function launchTerminal(port: number, scope: string, name: string) {
    const split = scope.indexOf(':');
    if (split < 1 || split === scope.length - 1) throw new Error('Missing launch folder');
    const base = projLaunch(port, encodeURIComponent(scope.slice(0, split)));
    const url = `${base}/${encodeURIComponent(name)}/terminal${scopeParam({ folder: scope.slice(split + 1) })}`;
    return {
      attach: () => http.request<string>('GET', url),
      write: (input: TerminalInput) => http.requestEmpty('POST', url, input),
    };
  }

  return { fetchLaunchStatuses, fetchLaunchConfigs, startLaunchConfig, stopLaunchConfig, launchTerminal };
}
