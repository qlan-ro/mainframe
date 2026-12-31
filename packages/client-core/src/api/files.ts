/**
 * File search, project tree, and filesystem browse REST wrappers.
 */

import type { SearchContentResult } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';
import { gitScopeBody, setScope, type GitScope } from './git-types';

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
export interface FileSearchOptions {
  limit?: number;
  /** Looks only in this folder. */
  path?: string;
  /** Finds pictures and PDFs too. */
  viewable?: boolean;
}

export interface ViewFileResult {
  content: string;
  /** True when the resolved file lies outside the active project or worktree. */
  external: boolean;
  /** Where the copy is, for a file kept with the chat when its worktree was deleted. */
  keptAt?: string;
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

export function createFilesApi(http: Http, createQuery: CreateQuery, getDaemonId?: () => string) {
  return {
    ...fileDiscovery(http, createQuery),
    ...sessionFiles(http, createQuery),
    ...fileReads(http, createQuery, getDaemonId),
    ...fileWrites(http),
    ...pathResolution(http, createQuery),
  };
}

interface FileContentResponse {
  path: string;
  content: string;
}

interface ProjectFileResponse extends FileContentResponse {
  contained: boolean;
  /** With `absolutePath`: a copy kept with the chat. */
  kept?: boolean;
  absolutePath?: string;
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
    scope?: string | GitScope,
    { limit = 30, path, viewable }: FileSearchOptions = {},
  ): Promise<FileResult[]> => {
    const qs = createQuery({ q: query, limit: String(limit) });
    if (path) qs.set('path', path);
    if (viewable) qs.set('viewable', 'true');
    setScope(qs, scope);
    return http.request<FileResult[]>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/search/files?${qs}`,
    );
  };

  const getFileTree = (
    port: number,
    projectId: string,
    dir = '.',
    scope?: string | GitScope,
  ): Promise<FileTreeEntry[]> => {
    const qs = createQuery({ path: dir });
    setScope(qs, scope);
    return http.request<FileTreeEntry[]>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/tree?${qs}`,
    );
  };

  /** The listing, with the real absolute path of the folder it came from. */
  function openFolder(port: number, dir: string, opts: BrowseOpts = {}): Promise<BrowseResponseData> {
    const qs = createQuery({ path: dir });
    if (opts.includeFiles !== undefined) qs.set('includeFiles', String(opts.includeFiles));
    if (opts.includeHidden !== undefined) qs.set('includeHidden', String(opts.includeHidden));
    return http.request<BrowseResponseData>('GET', `${http.apiBase(port)}/api/filesystem/browse?${qs}`);
  }

  async function browseFilesystem(port: number, dir: string, opts: BrowseOpts = {}): Promise<FileTreeEntry[]> {
    return (await openFolder(port, dir, opts)).entries;
  }

  const searchContent = (
    port: number,
    projectId: string,
    query: string,
    scopePath: string,
    opts: { includeIgnored?: boolean } & GitScope = {},
  ): Promise<SearchContentResult[]> => {
    const qs = createQuery({ q: query, path: scopePath });
    if (opts.includeIgnored) qs.set('includeIgnored', 'true');
    setScope(qs, opts);
    return http
      .request<{ results: SearchContentResult[] }>(
        'GET',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/search/content?${qs}`,
      )
      .then((data) => data.results);
  };

  return { searchFiles, getFileTree, openFolder, browseFilesystem, searchContent };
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

function fileReads(http: Http, createQuery: CreateQuery, getDaemonId?: () => string) {
  function readProjectFile(
    port: number,
    projectId: string,
    path: string,
    scope?: string | GitScope,
    encoding?: 'base64',
  ) {
    const qs = createQuery({ path });
    if (encoding) qs.set('encoding', encoding);
    setScope(qs, scope);
    return http.request<ProjectFileResponse>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files?${qs}`,
    );
  }

  async function getProjectFile(
    port: number,
    projectId: string,
    path: string,
    scope?: string | GitScope,
  ): Promise<string> {
    return (await readProjectFile(port, projectId, path, scope)).content;
  }

  async function getProjectFileBase64(
    port: number,
    projectId: string,
    path: string,
    scope?: string | GitScope,
  ): Promise<string> {
    return (await readProjectFile(port, projectId, path, scope, 'base64')).content;
  }

  /** `chatId`: a chat without a project, whose own folder a relative path is in. */
  async function getExternalFile(port: number, path: string, encoding?: 'base64', chatId?: string): Promise<string> {
    const qs = createQuery({ path });
    if (encoding) qs.set('encoding', encoding);
    if (chatId) qs.set('chatId', chatId);
    const data = await http.request<FileContentResponse>('GET', `${http.apiBase(port)}/api/files/external?${qs}`);
    return data.content;
  }

  async function getFileForView(
    port: number,
    projectId: string,
    path: string,
    scope?: string | GitScope,
    opts: { base64?: boolean } = {},
  ): Promise<ViewFileResult> {
    const base = http.apiBase(port);
    const daemonId = getDaemonId?.();
    const encoding = opts.base64 ? 'base64' : undefined;
    try {
      const { content, contained, kept, absolutePath } = await readProjectFile(port, projectId, path, scope, encoding);
      return { content, external: !contained, ...(kept && { keptAt: absolutePath }) };
    } catch (err) {
      const outside = err instanceof Error && err.message === 'Path outside project';
      if (!outside || !isAbsolutePath(path)) throw err;
      if (http.apiBase(port) !== base || getDaemonId?.() !== daemonId) throw err;
      const content = await getExternalFile(port, path, encoding);
      return { content, external: true };
    }
  }

  return { getProjectFile, getProjectFileBase64, getExternalFile, getFileForView };
}

function fileWrites(http: Http) {
  /**
   * Write a project file's UTF-8 content via the daemon (worktree-aware).
   * Calls PUT /api/projects/:id/files with a JSON body `{ path, content, chatId? | folder? }`.
   * The daemon validates and writes the file, returning `{ path }` on success.
   */
  async function saveProjectFile(
    port: number,
    projectId: string,
    path: string,
    content: string,
    scope?: string | GitScope,
  ): Promise<void> {
    await http.request<WriteFileResponse>(
      'PUT',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/files`,
      { path, content, ...gitScopeBody(scope) },
    );
  }

  return { saveProjectFile };
}

function pathResolution(http: Http, createQuery: CreateQuery) {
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
    scope?: string | GitScope,
  ): Promise<ResolvePathResult> {
    const qs = createQuery({ path: filePath });
    setScope(qs, scope);
    return http.request<ResolvePathResult>(
      'GET',
      `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/paths/resolve?${qs}`,
    );
  }

  return { resolvePath };
}
