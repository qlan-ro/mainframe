/** The files marked as viewed. A mark holds for the version of the file it was made on. */
import { useEffect, useMemo, useState } from 'react';
import { keepMarks, useReviewWork, type Marks } from './review-work';
import type { WorkingChangeFile } from './use-working-changes';

const NO_MARKS: Marks = new Map();

/** A scope that reports no versions can't tell whether a file changed since an earlier visit. */
const holds = (marks: Marks, earlier: Marks, { path, version }: WorkingChangeFile) => {
  const mark = marks.get(path);
  return mark !== undefined && (version === undefined ? mark !== earlier.get(path) : mark.version === version);
};

export function useViewedFiles(session: string, open: boolean, files: readonly WorkingChangeFile[]) {
  const marks = useReviewWork((all) => all[session]?.marks) ?? NO_MARKS;
  const [earlier, setEarlier] = useState(marks);
  useEffect(() => {
    if (open) setEarlier(useReviewWork.getState()[session]?.marks ?? NO_MARKS);
  }, [open, session]);
  const { viewed, viewedCount } = useMemo(() => {
    const paths = files.filter((file) => holds(marks, earlier, file)).map((file) => file.path);
    // git lists a path twice once it is untracked but still on disk.
    return { viewed: new Set(paths), viewedCount: paths.length };
  }, [files, marks, earlier]);

  function toggleViewed(file: WorkingChangeFile) {
    const next = new Map(marks);
    if (holds(marks, earlier, file)) next.delete(file.path);
    else next.set(file.path, { version: file.version });
    keepMarks(session, next);
  }

  return { viewed, viewedCount, toggleViewed };
}
