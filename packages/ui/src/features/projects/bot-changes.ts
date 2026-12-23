import type { BotEditUpdate, CoordinatorReplacement, DelegationUpdate, ProjectBot } from '@qlan-ro/mainframe-types';
import { ApiRequestError, type createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { cloudRequester, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ProjectAccess } from '../cloud/project-knowledge';

/** The bot changes the worker API and Cloud client don't offer yet. The routes are provisional. */
export interface BotChanges {
  edit(projectId: string, botId: string, input: BotEditUpdate): Promise<unknown>;
  remove(projectId: string, botId: string): Promise<unknown>;
  setDelegation(projectId: string, input: DelegationUpdate): Promise<unknown>;
  replaceCoordinator(projectId: string, input: CoordinatorReplacement): Promise<ProjectBot>;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>;

/** A worker without these routes answers 404 or 405 with no sentence of its own. */
function explain(label: string, error: unknown): never {
  const missing = error instanceof ApiRequestError && (error.status === 404 || error.status === 405);
  if (missing && error.message.includes(`(HTTP ${error.status})`))
    throw new Error(`Update Mainframe on ${label} to make this change.`);
  throw error;
}

export function createBotChanges(http: Http, label: string): BotChanges {
  function request<T>(method: 'PUT' | 'POST' | 'DELETE', projectId: string, path: string, input?: unknown) {
    const url = `${http.apiBase()}/api/projects/${encodeURIComponent(projectId)}/bots/${path}`;
    return http.request<T>(method, url, input).catch((e: unknown) => explain(label, e));
  }
  return {
    edit: (projectId, botId, input) => request('PUT', projectId, encodeURIComponent(botId), input),
    remove: (projectId, botId) => request('DELETE', projectId, encodeURIComponent(botId)),
    setDelegation: (projectId, input) => request('PUT', projectId, 'delegation', input),
    replaceCoordinator: (projectId, input) => request('POST', projectId, 'coordinator', input),
  };
}

/** Names the shared project's coordinator for every member. */
export function renameCoordinator({ account, project }: ProjectAccess, name: string): Promise<CloudProject> {
  return cloudRequester(account.transport)<CloudProject>(
    `/v1/projects/${encodeURIComponent(project.id)}/coordinator`,
    'PUT',
    { name, revision: project.coordinatorRevision },
  );
}
