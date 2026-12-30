import { useEffect, useMemo, useState } from 'react';
import { getWorkingDiff } from '@/lib/api/git';
import type { WorkingChangeFile } from './use-working-changes';

export interface MovedFile {
  path: string;
  oldPath: string;
}

interface MovedFilesProps {
  port: number;
  projectId: string | undefined;
  chatId?: string;
  draftFolder: string | undefined;
  files: readonly WorkingChangeFile[];
  /** What the old side is read from; HEAD when absent. */
  base?: string;
  enabled: boolean;
}

interface Candidate extends MovedFile {
  /** Changes when either side may have. */
  key: string;
}

/** Questions to the worker at a time. */
const AT_ONCE = 6;

/** The worker compared them itself: a new file with the content of a deleted one. */
export const isPlainMove = ({ status, oldPath }: WorkingChangeFile) => status === 'added' && oldPath !== undefined;

/** Git calls a file renamed that is only similar, so its content is compared. */
const candidatesIn = (files: readonly WorkingChangeFile[]): Candidate[] =>
  files.flatMap((file) => {
    const { path, oldPath, version } = file;
    return oldPath && !isPlainMove(file) ? [{ path, oldPath, key: JSON.stringify([path, version, oldPath]) }] : [];
  });

/** The files that are the same as before in another place. Each candidate's content is compared once. */
export function useMovedFiles(props: MovedFilesProps): MovedFile[] {
  const { port, projectId, chatId, draftFolder, files, base, enabled } = props;
  const place = JSON.stringify([port, projectId, chatId, draftFolder, base]);
  const candidates = useMemo(() => (enabled ? candidatesIn(files) : []), [enabled, files]);
  const [compared, setCompared] = useState<{ place: string; same: ReadonlyMap<string, boolean> }>({
    place,
    same: new Map(),
  });
  const same = compared.place === place ? compared.same : undefined;

  useEffect(() => {
    if (!projectId) return;
    const waiting = candidates.filter(({ key }) => same?.get(key) === undefined);
    if (!waiting.length) return;
    let cancelled = false;
    const compare = async ({ path, oldPath, key }: Candidate) => {
      const read = { base, oldPath, chatId, folder: draftFolder };
      const equal = await getWorkingDiff(port, projectId, path, read)
        // A file that isn't text comes back empty, which says nothing about it.
        .then(({ original, modified }) => original !== '' && original === modified)
        .catch((error) => {
          console.warn('[review] could not compare a moved file', path, error);
          return false;
        });
      return [key, equal] as const;
    };
    void (async () => {
      const answers = new Map(same);
      for (let start = 0; start < waiting.length && !cancelled; start += AT_ONCE) {
        const batch = await Promise.all(waiting.slice(start, start + AT_ONCE).map(compare));
        for (const [key, equal] of batch) answers.set(key, equal);
      }
      if (!cancelled) setCompared({ place, same: answers });
    })();
    return () => {
      cancelled = true;
    };
  }, [candidates, same, place, port, projectId, chatId, draftFolder, base]);

  return useMemo(() => {
    const plain = files.flatMap((file) => (isPlainMove(file) ? [{ path: file.path, oldPath: file.oldPath! }] : []));
    return [...plain, ...candidates.filter(({ key }) => same?.get(key))].sort((a, b) => a.path.localeCompare(b.path));
  }, [files, candidates, same]);
}
