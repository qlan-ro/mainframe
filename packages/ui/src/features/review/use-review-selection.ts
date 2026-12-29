import { useCallback, useEffect, useMemo, useState } from 'react';
import { firstListed } from './ReviewFileTree';
import type { FileGroup } from './ReviewFileGroups';
import type { ReviewFiles } from './use-review-files';

interface Selection {
  file: string | null;
  /** The group at the end of the list that `file` was opened from, or that shows its own list. */
  group: FileGroup | null;
}

const NONE: Selection = { file: null, group: null };

/** What the middle of Review shows. It starts on the first file, and moves on when its file leaves the list. */
export function useReviewSelection({ listed, moved, generated }: ReviewFiles, open: boolean) {
  const [{ file, group }, setSelection] = useState(NONE);
  const selected = useMemo(
    () => (group === 'generated' ? generated : listed).find(({ path }) => path === file),
    [group, generated, listed, file],
  );
  const groupShown = group === 'moved' ? moved.length > 0 : group === 'generated' && generated.length > 0;

  useEffect(() => {
    if (!open || selected || (groupShown && !file)) return;
    const first = firstListed(listed);
    if (first) setSelection({ file: first.path, group: null });
    else if (moved.length) setSelection({ file: null, group: 'moved' });
    else if (generated.length) setSelection({ file: null, group: 'generated' });
  }, [open, selected, groupShown, file, listed, moved, generated]);

  return {
    selectedFile: file,
    selected,
    group,
    selectFile: useCallback((path: string) => setSelection({ file: path, group: null }), []),
    selectGroup: useCallback((next: FileGroup) => setSelection({ file: null, group: next }), []),
    openGenerated: useCallback((path: string) => setSelection({ file: path, group: 'generated' }), []),
    clearSelection: useCallback(() => setSelection(NONE), []),
  };
}
