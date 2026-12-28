import { createLaunchApi } from '@qlan-ro/mainframe-client-core/api/launch';
import { normalizeGitScope, type GitScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import * as http from './http';
export type { LaunchOutputEntry, LaunchStatusData } from '@qlan-ro/mainframe-client-core/api/launch';

const api = createLaunchApi(http);
export const { fetchLaunchStatuses, fetchLaunchConfigs, stopLaunchConfig, launchTerminal } = api;

/** On the desktop, a start without a chat comes from a session not sent yet. */
export const startLaunchConfig = (
  port: number,
  projectId: string,
  name: string,
  scope?: string | GitScope,
): Promise<void> => api.startLaunchConfig(port, projectId, name, scope, !normalizeGitScope(scope).chatId);
