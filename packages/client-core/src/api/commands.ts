/**
 * Commands REST wrapper — the daemon's slash commands: Mainframe's own
 * built-ins plus whatever the registered adapters expose.
 *
 * Global, not per-project: the endpoint takes no arguments, and the registry
 * behind it is static.
 */
import type { CustomCommand } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createCommandsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const getCommands = (port: number): Promise<CustomCommand[]> =>
    http.request<CustomCommand[]>('GET', `${http.apiBase(port)}/api/commands`);

  return { getCommands };
}
