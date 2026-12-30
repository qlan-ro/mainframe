import { useEffect } from 'react';
import { resumeDeletes } from './delete-with-undo';

/** Finishes the deletions of a window that closed before their ten seconds were over. */
export function ResumeDeletes() {
  useEffect(resumeDeletes, []);
  return null;
}
