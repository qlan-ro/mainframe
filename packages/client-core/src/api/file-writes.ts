import type { createHttpClient } from './http';
import { gitScopeBody, type GitScope } from './git-types';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>;

export function fileWrites(http: Http) {
  // Omitting the base asks the worker to create a missing file.
  async function saveProjectFile(
    port: number,
    projectId: string,
    path: string,
    content: string,
    scope?: string | GitScope,
    base?: string,
  ): Promise<void> {
    await http.request<{ path: string }>(
      'PUT',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files`,
      { path, content, base, ...gitScopeBody(scope) },
    );
  }

  return { saveProjectFile };
}
