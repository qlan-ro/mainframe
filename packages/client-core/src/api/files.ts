/**
 * File search, project tree, and filesystem browse REST wrappers.
 */

import type { SearchContentResult } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export interface FileResult {
  name: string;
  path: string;
  type: string;
  exact: boolean;
}
export interface FileTreeEntry {
  name: string;
  type: 'file' | 'directory';
  path: string;
}
export interface SessionFile {
  /** Relative to the session's worktree (or project). */
  path: string;
  /** `added` when the session created it, `deleted` when it no longer exists. */
  status: 'added' | 'modified' | 'deleted';
}
export interface SessionDiff {
  original: string;
  modified: string;
  /**
   * `session`: the file before the session's first edit and after its last,
   * replayed from the transcript. `git`: the edits could not be replayed
   * (later work changed the file), so this is the file at the last commit
   * before the session started against the working tree.
   */
  source: 'session' | 'git';
}
export interface ViewFileResult {
  content: string;
  /** True when the file was served by the read-only external endpoint. */
  external: boolean;
}
export interface ResolvePathResult {
  /** Path relative to the effective base (project root or worktree). */
  relative: string;
  /** Realpath-resolved absolute path on the host filesystem. */
  absolute: string;
  /** Whether the base is the project root or a live worktree. */
  baseKind: 'project' | 'worktree';
  /** The effective base directory (realpath-resolved). */
  basePath: string;
  /** True when absolute is strictly inside basePath; false for external paths. */
  contained: boolean;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>;

export function createFilesApi(http: Http, createQuery: CreateQuery) {
  const projectFilesApi = projectFiles(http, createQuery);
  return {
    ...fileDiscovery(http, createQuery),
    ...sessionFiles(http, createQuery),
    ...projectFilesApi,
    ...fileView(http, projectFilesApi),
    ...pathResolution(http, createQuery),
  };
}

interface FileContentResponse {
  path: string;
  content: string;
}

const isAbsolutePath = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');

interface WriteFileResponse {
  path: string;
}

interface BrowseOpts {
  includeFiles?: boolean;
  includeHidden?: boolean;
}

interface BrowseResponseData {
  path: string;
  entries: FileTreeEntry[];
}

function fileDiscovery(http: Http, createQuery: CreateQuery) {
  const searchFiles = (
    port: number,
    projectId: string,
    query: string,
    chatId?: string,
    limit = 30,
  ): Promise<FileResult[]> => {
    const qs = createQuery({ q: query, limit: String(limit) });
    if (chatId) qs.set('chatId', chatId);
    return http.request<FileResult[]>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/search/files?${qs}`,
    );
  };

  const getFileTree = (port: number, projectId: string, dir = '.', chatId?: string): Promise<FileTreeEntry[]> => {
    const qs = createQuery({ path: dir });
    if (chatId) qs.set('chatId', chatId);
    return http.request<FileTreeEntry[]>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/tree?${qs}`,
    );
  };

  async function browseFilesystem(port: number, dir: string, opts: BrowseOpts = {}): Promise<FileTreeEntry[]> {
    const qs = createQuery({ path: dir });
    if (opts.includeFiles !== undefined) qs.set('includeFiles', String(opts.includeFiles));
    if (opts.includeHidden !== undefined) qs.set('includeHidden', String(opts.includeHidden));
    const data = await http.request<BrowseResponseData>('GET', `${http.apiBase(port)}/api/filesystem/browse?${qs}`);
    return data.entries;
  }

  const searchContent = (
    port: number,
    projectId: string,
    query: string,
    scopePath: string,
    opts: { includeIgnored?: boolean; chatId?: string } = {},
  ): Promise<SearchContentResult[]> => {
    const qs = createQuery({ q: query, path: scopePath });
    if (opts.includeIgnored) qs.set('includeIgnored', 'true');
    if (opts.chatId) qs.set('chatId', opts.chatId);
    return http
      .request<{ results: SearchContentResult[] }>(
        'GET',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/search/content?${qs}`,
      )
      .then((data) => data.results);
  };

  return { searchFiles, getFileTree, browseFilesystem, searchContent };
}

function sessionFiles(http: Http, createQuery: CreateQuery) {
  /** A file the agent wrote or edited during a chat session. */

  /** Every file the agent wrote or edited during a chat session, committed or not. */
  async function getSessionFiles(port: number, chatId: string): Promise<SessionFile[]> {
    const data = await http.request<{ files: SessionFile[] }>(
      'GET',
      `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/session-files`,
    );
    return data.files ?? [];
  }

  /** One session file before and after the session's edits. */
  async function getSessionDiff(port: number, chatId: string, file: string): Promise<SessionDiff> {
    const qs = createQuery({ file });
    return http.request<SessionDiff>(
      'GET',
      `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/session-diff?${qs}`,
    );
  }

  return { getSessionFiles, getSessionDiff };
}

function projectFiles(http: Http, createQuery: CreateQuery) {
  /**
   * Read a project file's UTF-8 content via the daemon (worktree-aware). Accepts
   * a repo-relative path (file tree) OR an absolute path under the project
   * (chat tool-cards) — the daemon resolves both against the worktree base.
   */
  async function getProjectFile(port: number, projectId: string, path: string, chatId?: string): Promise<string> {
    const qs = createQuery({ path });
    if (chatId) qs.set('chatId', chatId);
    const data = await http.request<FileContentResponse>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files?${qs}`,
    );
    return data.content;
  }

  /**
   * Read a project file's content as a base64 string via the daemon
   * (worktree-aware). Same path resolution as `getProjectFile` but appends
   * `encoding=base64` — suitable for binary files (images, PDFs).
   */
  async function getProjectFileBase64(port: number, projectId: string, path: string, chatId?: string): Promise<string> {
    const qs = createQuery({ path, encoding: 'base64' });
    if (chatId) qs.set('chatId', chatId);
    const data = await http.request<FileContentResponse>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files?${qs}`,
    );
    return data.content;
  }

  /**
   * Read a file OUTSIDE any project root via the daemon's read-only external
   * endpoint (`GET /api/files/external`). Absolute paths only. The daemon
   * blocklists known-sensitive paths (SSH keys, shadow, sudoers, …) and rejects
   * directories. There is deliberately NO write counterpart — external files are
   * view-only.
   */
  async function getExternalFile(port: number, path: string, encoding?: 'base64'): Promise<string> {
    const qs = createQuery({ path });
    if (encoding) qs.set('encoding', encoding);
    const data = await http.request<FileContentResponse>('GET', `${http.apiBase(port)}/api/files/external?${qs}`);
    return data.content;
  }

  return { getProjectFile, getProjectFileBase64, getExternalFile };
}

function fileView(
  http: Http,
  { getProjectFile, getProjectFileBase64, getExternalFile }: ReturnType<typeof projectFiles>,
) {
  // Only absolute paths outside the project can fall back to the read-only endpoint.
  async function getFileForView(
    port: number,
    projectId: string,
    path: string,
    chatId?: string,
    opts: { base64?: boolean } = {},
  ): Promise<ViewFileResult> {
    const encoding = opts.base64 ? ('base64' as const) : undefined;
    try {
      const content = encoding
        ? await getProjectFileBase64(port, projectId, path, chatId)
        : await getProjectFile(port, projectId, path, chatId);
      return { content, external: false };
    } catch (err) {
      const outside = err instanceof Error && err.message === 'Path outside project';
      if (!outside || !isAbsolutePath(path)) throw err;
      const content = await getExternalFile(port, path, encoding);
      return { content, external: true };
    }
  }

  /**
   * Write a project file's UTF-8 content via the daemon (worktree-aware).
   * Calls PUT /api/projects/:id/files with a JSON body `{ path, content, chatId? }`.
   * The daemon validates and writes the file, returning `{ path }` on success.
   */
  async function saveProjectFile(
    port: number,
    projectId: string,
    path: string,
    content: string,
    chatId?: string,
  ): Promise<void> {
    const body: { path: string; content: string; chatId?: string } = { path, content };
    if (chatId) body.chatId = chatId;
    await http.request<WriteFileResponse>(
      'PUT',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files`,
      body,
    );
  }

  return { getFileForView, saveProjectFile };
}

function pathResolution(http: Http, createQuery: CreateQuery) {
  /** Shape returned by GET /api/projects/:id/paths/resolve */

  /**
   * Resolve a path through the daemon's validated resolver (worktree-aware).
   * Accepts relative or absolute paths; returns the canonical absolute, relative,
   * baseKind, basePath, and containment flag.
   *
   * Use this whenever a feature needs the HOST absolute path — never reconstruct
   * it client-side by concatenating basePath + relative.
   */
  async function resolvePath(
    port: number,
    projectId: string,
    filePath: string,
    chatId?: string,
  ): Promise<ResolvePathResult> {
    const qs = createQuery({ path: filePath });
    if (chatId) qs.set('chatId', chatId);
    return http.request<ResolvePathResult>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/paths/resolve?${qs}`,
    );
  }

  return { resolvePath };
}
