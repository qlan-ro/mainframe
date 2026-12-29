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
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

const candidate = (file: WorkingChangeFile, oldPath: string, oldVersion = ''): Candidate => ({
  path: file.path,
  oldPath,
  key: JSON.stringify([file.path, file.version, oldPath, oldVersion]),
});

/** Takes the one file `of` names out of `from`. With several, nobody can say which of them moved. */
function takeOnly(
  from: WorkingChangeFile[],
  fits: (file: WorkingChangeFile) => boolean,
): WorkingChangeFile | undefined {
  const found = from.filter(fits);
  if (found.length !== 1) return undefined;
  from.splice(from.indexOf(found[0]!), 1);
  return found[0];
}

/** Until Git has staged a move, it lists the file as deleted in one place and new in the other. */
export function moveCandidates(files: readonly WorkingChangeFile[]): Candidate[] {
  const renamed = files.filter((file) => file.oldPath).map((file) => candidate(file, file.oldPath!));
  const kept = new Set(files.filter((file) => file.status !== 'deleted').map(({ path }) => path));
  const gone = files.filter((file) => file.status === 'deleted' && file.deletions && !kept.has(file.path));
  const added = files.filter((file) => file.status === 'added' && file.additions);
  const pairs: Candidate[] = [];
  for (const sameName of [true, false]) {
    for (const file of [...added]) {
      const from = takeOnly(
        gone,
        (old) => old.deletions === file.additions && (!sameName || nameOf(old.path) === nameOf(file.path)),
      );
      if (!from) continue;
      added.splice(added.indexOf(file), 1);
      pairs.push(candidate(file, from.path, from.version));
    }
  }
  return [...renamed, ...pairs];
}

/** The files that are the same as before in another place. Each candidate's content is compared once. */
export function useMovedFiles(props: MovedFilesProps): MovedFile[] {
  const { port, projectId, chatId, draftFolder, files, base, enabled } = props;
  const place = JSON.stringify([port, projectId, chatId, draftFolder, base]);
  const candidates = useMemo(() => (enabled ? moveCandidates(files) : []), [enabled, files]);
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

  return useMemo(
    () => candidates.filter(({ key }) => same?.get(key)).sort((a, b) => a.path.localeCompare(b.path)),
    [candidates, same],
  );
}
