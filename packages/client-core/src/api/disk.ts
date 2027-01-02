import type { ClaudeChats, DiskSpace, OlderStore, WorktreeSpaceReport } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createDiskApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>) {
  return {
    readDiskSpace: (port: number): Promise<DiskSpace> => http.request('GET', `${http.apiBase(port)}/api/disk`),
    readOlderStores: (port: number): Promise<OlderStore[]> =>
      http.request('GET', `${http.apiBase(port)}/api/older-stores`),
    /** `fresh` reads the folders again unless that just happened. Ask again while it measures. */
    readWorktreeSpace: (port: number, fresh = false): Promise<WorktreeSpaceReport> =>
      http.request('GET', `${http.apiBase(port)}/api/worktrees/space${fresh ? '?fresh=true' : ''}`),
    /** Its branch stays. Fails with the reason when the worktree can't go after all. */
    deleteUnusedWorktree: (port: number, path: string): Promise<void> =>
      http.requestEmpty('POST', `${http.apiBase(port)}/api/worktrees/delete`, { path }),
    /** `size` also measures them, which takes a moment. */
    readClaudeChats: (port: number, size = false): Promise<ClaudeChats> =>
      http.request('GET', `${http.apiBase(port)}/api/settings/claude-chats${size ? '?size=true' : ''}`),
    keepClaudeChats: (port: number, keepDays: number): Promise<void> =>
      http.requestEmpty('PUT', `${http.apiBase(port)}/api/settings/claude-chats`, { keepDays }),
  };
}
