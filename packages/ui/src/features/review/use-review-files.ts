import { useMemo } from 'react';
import { isGenerated } from './generated-files';
import { useMovedFiles, type MovedFile } from './use-moved-files';
import type { ChangeScope, WorkingChanges, WorkingChangeFile } from './use-working-changes';

export interface ReviewFiles {
  /** The files to read. */
  listed: WorkingChangeFile[];
  moved: MovedFile[];
  generated: WorkingChangeFile[];
  /** A moved file counts once. */
  count: number;
  totalAdditions?: number;
  totalDeletions?: number;
}

interface Place {
  port: number;
  projectId: string | undefined;
  chatId?: string;
  draftFolder: string | undefined;
  scope: ChangeScope;
}

const less = (total: number | undefined, files: WorkingChangeFile[], side: 'additions' | 'deletions') =>
  total === undefined ? undefined : files.reduce((sum, file) => sum - (file[side] ?? 0), total);

/** Parts the changes into what needs reading and what doesn't: moved and generated files. */
export function useReviewFiles(changes: WorkingChanges, place: Place): ReviewFiles {
  const { files, mergeBase, totalAdditions, totalDeletions } = changes;
  const { scope, ...folder } = place;
  // The session's own record has no moves in it.
  const enabled = scope === 'uncommitted' || (scope === 'branch' && mergeBase !== null);
  const base = scope === 'branch' ? (mergeBase ?? undefined) : undefined;
  const moved = useMovedFiles({ ...folder, files, base, enabled });
  return useMemo(() => {
    const to = new Set(moved.map(({ path }) => path));
    const from = new Set(moved.map(({ oldPath }) => oldPath));
    const isMove = ({ path, status }: WorkingChangeFile) => (status === 'deleted' ? from : to).has(path);
    const read = files.filter((file) => !isMove(file));
    const same = files.filter(isMove);
    const generated = read.filter(({ path }) => isGenerated(path));
    return {
      listed: read.filter(({ path }) => !isGenerated(path)),
      moved,
      generated,
      count: read.length + moved.length,
      totalAdditions: less(totalAdditions, same, 'additions'),
      totalDeletions: less(totalDeletions, same, 'deletions'),
    };
  }, [files, moved, totalAdditions, totalDeletions]);
}
