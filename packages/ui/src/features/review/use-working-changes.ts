/**
 * use-working-changes — the one hook every change surface reads.
 *
 * The review modal, the session panel's Changes row and the change-scope
 * switcher all want the same thing at different fidelities, and used to fetch it
 * three ways with three staleness stories. This owns the fetches, the merge, and
 * a single invalidation policy (use-tree-signals), gated by `enabled` so a closed
 * modal still fetches nothing.
 *
 * Scopes report different fidelities and the shape says so: where the daemon has
 * no counts or no per-file status, the field is `undefined`. A fabricated `0`
 * would read as "no changes", which is a different claim.
 *
 * `session` is every file the session wrote or edited, committed or not, read
 * from its transcript; its diffs replay the session's own edits (see
 * `getSessionDiff`) rather than reading git.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GitOperation } from '@qlan-ro/mainframe-types';
import { getBranchDiffs, getGitBranch, getGitWorkingTree, getWorkingStat, type GitScope } from '@/lib/api/git';
import { getSessionFiles } from '@/lib/api/files';
import { errorMessage } from '@/lib/error-message';
import { gitStatusKind } from '@/lib/git-status-kind';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { gitStatusToFiles, type ReviewFile } from './git-status-to-files';
import { isPlainMove } from './use-moved-files';
import { useTreeSignals } from './use-tree-signals';

export type ChangeScope = 'session' | 'uncommitted' | 'branch';

export interface WorkingChangeFile {
  path: string;
  status?: ReviewFile['status'];
  /** Source path of a rename — where the diff reads the original from. */
  oldPath?: string;
  /** `uncommitted` only: differs once the file's content may have changed. */
  version?: string;
  /** Absent for scopes with no per-file stat (`session`, `branch`). */
  additions?: number;
  deletions?: number;
}

interface ChangesPayload {
  files: WorkingChangeFile[];
  totalAdditions?: number;
  totalDeletions?: number;
  branch: string | null;
  /** `branch` scope only — the comparison line's other half. */
  baseBranch: string | null;
  mergeBase: string | null;
  /** `uncommitted` only: names the tree `files` was read from, for a commit of exactly those. */
  treeState?: string;
  /** Not known for `session`. */
  activeOperation?: GitOperation;
}

export interface WorkingChanges extends ChangesPayload {
  /** The files are not known yet: no read of this scope has succeeded, and none has just failed. */
  pending: boolean;
  error: boolean;
  /** Why the last read failed. */
  errorReason?: string;
  refetch: () => void;
}

export interface UseWorkingChangesOptions {
  port: number;
  projectId: string | null | undefined;
  chatId?: string;
  /** Where an unsent session will run: it has no chat to find its checkout by. */
  draftFolder: string | undefined;
  /** Defaults to `uncommitted` — the scope every existing consumer wanted. */
  scope?: ChangeScope;
  /** Defaults to true; the review modal only fetches while it is open. */
  enabled?: boolean;
  /**
   * A non-project chat has no git repo and no session-file cwd worth reading
   * (todo #346) — set from `useActiveIdentity().noProject`. Blocks every scope.
   */
  noProject?: boolean;
  /** Defaults to true. A surface that names the branch from another source skips the extra git read. */
  withBranch?: boolean;
}

export interface ChangesSummary {
  fileCount: number;
  additions?: number;
  deletions?: number;
}

const EMPTY: ChangesPayload = { files: [], branch: null, baseBranch: null, mergeBase: null };

/** `total` without the lines of `files`, which nobody has to read. */
export const less = (
  total: number | undefined,
  files: readonly WorkingChangeFile[],
  side: 'additions' | 'deletions',
) => (total === undefined ? undefined : files.reduce((sum, file) => sum - (file[side] ?? 0), total));

/** How much there is to review: a moved file counts once, as in the review itself. */
export function toChangesSummary(
  changes: Pick<WorkingChanges, 'files' | 'totalAdditions' | 'totalDeletions'>,
): ChangesSummary {
  const moved = changes.files.filter(isPlainMove);
  const from = new Set(moved.map(({ oldPath }) => oldPath));
  const gone = changes.files.filter(({ path, status }) => status === 'deleted' && from.has(path));
  return {
    fileCount: changes.files.length - gone.length,
    additions: less(changes.totalAdditions, moved, 'additions'),
    deletions: less(changes.totalDeletions, gone, 'deletions'),
  };
}

async function fetchUncommitted(
  port: number,
  projectId: string,
  checkout: string | GitScope | undefined,
  withBranch: boolean,
): Promise<ChangesPayload> {
  const [tree, stat, branchRes] = await Promise.all([
    getGitWorkingTree(port, projectId, checkout),
    getWorkingStat(port, projectId, checkout).catch(() => undefined),
    withBranch ? getGitBranch(port, projectId, checkout).catch(() => ({ branch: null })) : { branch: null },
  ]);
  return {
    files: gitStatusToFiles(tree.files, stat),
    treeState: tree.treeState,
    activeOperation: tree.activeOperation,
    totalAdditions: stat?.totalAdditions,
    totalDeletions: stat?.totalDeletions,
    branch: branchRes.branch,
    baseBranch: null,
    mergeBase: null,
  };
}

async function fetchSession(port: number, projectId: string, chatId: string): Promise<ChangesPayload> {
  const [files, branchRes] = await Promise.all([
    getSessionFiles(port, chatId),
    getGitBranch(port, projectId, chatId).catch(() => ({ branch: null })),
  ]);
  return { ...EMPTY, files, branch: branchRes.branch };
}

async function fetchBranch(port: number, projectId: string, checkout?: string | GitScope): Promise<ChangesPayload> {
  const data = await getBranchDiffs(port, projectId, checkout);
  return {
    files: data.files.map((file) => ({
      path: file.path,
      status: gitStatusKind(file.status),
      ...(file.oldPath ? { oldPath: file.oldPath } : {}),
    })),
    branch: data.branch,
    baseBranch: data.baseBranch,
    mergeBase: data.mergeBase,
    activeOperation: data.activeOperation,
  };
}

interface Loaded {
  /** The session and scope the files are of. */
  place: string;
  payload: ChangesPayload;
  answered: boolean;
}

export function useWorkingChanges({
  port,
  projectId,
  chatId,
  draftFolder,
  scope = 'uncommitted',
  enabled = true,
  noProject = false,
  withBranch = true,
}: UseWorkingChangesOptions): WorkingChanges {
  // Right after a switch the previous session's or scope's files must not be read as the new one's.
  const place = JSON.stringify([port, projectId, chatId, draftFolder, scope]);
  const [loaded, setLoaded] = useState<Loaded>({ place, payload: EMPTY, answered: false });
  const payload = loaded.place === place ? loaded.payload : EMPTY;
  const [loading, setLoading] = useState(false);
  const [errorReason, setErrorReason] = useState<string>();
  const error = errorReason !== undefined;
  const [refreshKey, setRefreshKey] = useState(0);

  const refetch = useCallback(() => setRefreshKey((key) => key + 1), []);

  // Every scope reads git through the project; `session` also needs the chat.
  // Git work waits for the first paint, so it does not compete with the chat being opened.
  const painted = useAfterFirstPaint();
  const wanted = enabled && !noProject && Boolean(projectId) && (scope !== 'session' || Boolean(chatId));
  const canFetch = painted && wanted;
  const pending = wanted && !error && !(loaded.answered && loaded.place === place);

  useEffect(() => {
    if (!canFetch) {
      setLoaded({ place, payload: EMPTY, answered: false });
      setLoading(false);
      setErrorReason(undefined);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorReason(undefined);
    const checkout = draftFolder ? { folder: draftFolder } : chatId;
    const request =
      scope === 'session'
        ? fetchSession(port, projectId!, chatId!)
        : scope === 'branch'
          ? fetchBranch(port, projectId!, checkout)
          : fetchUncommitted(port, projectId!, checkout, withBranch);
    request
      .then((next) => {
        if (cancelled) return;
        setLoaded({ place, payload: next, answered: true });
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn('[use-working-changes] failed to load changes', scope, projectId, err);
        setLoaded({ place, payload: EMPTY, answered: false });
        setErrorReason(errorMessage(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canFetch, place, port, projectId, chatId, draftFolder, scope, withBranch, refreshKey]);

  useTreeSignals({ active: canFetch, reading: loading, chatId, refetch });

  return useMemo(
    () => ({ ...payload, pending, error, errorReason, refetch }),
    [payload, pending, error, errorReason, refetch],
  );
}
