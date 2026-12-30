import { setScope, type GitScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { apiBase } from '../api/http';
import { getActiveDaemon } from '../daemon/active-daemon';
import { pathToFileUri } from '@/lib/files/file-uri';

/** The folders with a `tsconfig.json`, or the whole base when there are none. */
export async function discoverWorkspaceFolders(
  projectId: string,
  resolvedBase: string,
  scope: GitScope,
): Promise<{ uri: string; name: string }[]> {
  const base = apiBase();
  const qs = new URLSearchParams({ q: 'tsconfig.json', limit: '20' });
  setScope(qs, scope);
  const { token } = getActiveDaemon();
  const authHeader: Record<string, string> = token !== null ? { Authorization: `Bearer ${token}` } : {};
  try {
    const res = await fetch(`${base}/api/projects/${projectId}/search/files?${qs}`, {
      headers: authHeader,
    });
    const envelope = (await res.json()) as {
      success: boolean;
      data?: { path: string; type: string }[];
    };
    const files = envelope.success && envelope.data ? envelope.data : [];
    const dirs = new Set<string>();
    for (const f of files) {
      if (f.type !== 'file' || !f.path.endsWith('tsconfig.json')) continue;
      const dir = f.path.substring(0, f.path.lastIndexOf('/'));
      if (dir) dirs.add(dir);
    }
    if (dirs.size === 0) {
      return [{ uri: pathToFileUri(resolvedBase), name: resolvedBase.split('/').pop() ?? '' }];
    }
    return [...dirs].map((d) => ({ uri: pathToFileUri(`${resolvedBase}/${d}`), name: d.split('/').pop() ?? d }));
  } catch (err) {
    console.warn('[lsp] discoverWorkspaceFolders failed', err);
    return [{ uri: pathToFileUri(resolvedBase), name: resolvedBase.split('/').pop() ?? '' }];
  }
}
