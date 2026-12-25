/** The files marked as viewed. A mark holds for the version of the file it was made on. */
import { useCallback, useMemo, useState } from 'react';
import type { WorkingChangeFile } from './use-working-changes';

type Marks = ReadonlyMap<string, string | undefined>;

const NO_MARKS: Marks = new Map();

/** A scope that reports no versions takes a mark made on any. */
const holds = (marks: Marks, { path, version }: WorkingChangeFile) =>
  marks.has(path) && (version === undefined || marks.get(path) === version);

export function useViewedFiles(files: readonly WorkingChangeFile[]) {
  const [marks, setMarks] = useState(NO_MARKS);
  const { viewed, viewedCount } = useMemo(() => {
    const paths = files.filter((file) => holds(marks, file)).map((file) => file.path);
    // git lists a path twice once it is untracked but still on disk.
    return { viewed: new Set(paths), viewedCount: paths.length };
  }, [files, marks]);

  function toggleViewed(file: WorkingChangeFile) {
    setMarks((prev) => {
      const next = new Map(prev);
      if (holds(prev, file)) next.delete(file.path);
      else next.set(file.path, file.version);
      return next;
    });
  }

  const clearViewed = useCallback(() => setMarks(NO_MARKS), []);

  return { viewed, viewedCount, toggleViewed, clearViewed };
}
