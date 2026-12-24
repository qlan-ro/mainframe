/**
 * Launch REST client for the daemon API.
 *
 * Wraps the live launch endpoints (no daemon contract change):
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

export interface LaunchOutputEntry {
  stream: 'stdout' | 'stderr';
  data: string;
}
export interface LaunchStatusData {
  statuses: Record<string, string>;
  tunnelUrls: Record<string, string>;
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
  function chatParam(chatId?: string): string {
    return chatId ? `?chatId=${encodeURIComponent(chatId)}` : '';
  }

  function projLaunch(port: number, projectId: string): string {
    return `${http.apiBase(port)}/api/projects/${projectId}/launch`;
  }

  function fetchLaunchStatuses(port: number, projectId: string, chatId?: string): Promise<LaunchStatusData> {
    return http.request<LaunchStatusData>('GET', `${projLaunch(port, projectId)}/status${chatParam(chatId)}`);
  }

  function fetchLaunchConfigs(port: number, projectId: string, chatId?: string): Promise<LaunchConfiguration[]> {
    return http.request<LaunchConfiguration[]>('GET', `${projLaunch(port, projectId)}/configs${chatParam(chatId)}`);
  }

  /** `unsentSession`: no saved chat speaks for the caller, so its server outlives the folder's last saved chat. */
  function startLaunchConfig(
    port: number,
    projectId: string,
    name: string,
    chatId?: string,
    unsentSession = false,
  ): Promise<void> {
    const query = unsentSession ? '?unsentSession=true' : chatParam(chatId);
    return http.requestEmpty('POST', `${projLaunch(port, projectId)}/${encodeURIComponent(name)}/start${query}`);
  }

  function stopLaunchConfig(port: number, projectId: string, name: string, chatId?: string): Promise<void> {
    return http.requestEmpty(
      'POST',
      `${projLaunch(port, projectId)}/${encodeURIComponent(name)}/stop${chatParam(chatId)}`,
    );
  }

  return { fetchLaunchStatuses, fetchLaunchConfigs, startLaunchConfig, stopLaunchConfig };
}
