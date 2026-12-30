/** What new worktrees of a project get, and the setup a session's first message waits for. */
import type { WorktreeContents, WorktreeSetup } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createWorktreeSetupApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  const project = (port: number, projectId: string, folder?: string) =>
    `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/worktree-setup${
      folder ? `?folder=${encodeURIComponent(folder)}` : ''
    }`;
  const chat = (port: number, chatId: string) =>
    `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/worktree-setup`;
  return {
    readWorktreeContents: (port: number, projectId: string, folder?: string): Promise<WorktreeContents> =>
      http.request('GET', project(port, projectId, folder)),
    /** `commands`: one per line. */
    keepWorktreeContents: (
      port: number,
      projectId: string,
      folder: string | undefined,
      kept: { copyFiles?: string[]; commands?: string },
    ): Promise<void> => http.requestEmpty('PUT', project(port, projectId, folder), kept),
    readWorktreeSetup: (port: number, chatId: string): Promise<WorktreeSetup | null> =>
      http.request('GET', chat(port, chatId)),
    retryWorktreeSetup: (port: number, chatId: string): Promise<void> =>
      http.requestEmpty('POST', `${chat(port, chatId)}/retry`),
    /** Sends the waiting message. Commands that still run go on. */
    startWithoutSetup: (port: number, chatId: string): Promise<void> =>
      http.requestEmpty('POST', `${chat(port, chatId)}/start`),
  };
}
