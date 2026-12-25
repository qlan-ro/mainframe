/**
 * use-recent-files — the N most-recently-changed files for the active project,
 * for the empty Files-surface picker's "Recent" section. Sourced from git status
 * (recently-changed; recently-opened would need tab-history persistence we don't
 * keep). Empty until loaded / no project.
 */
import { useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getGitStatus, type GitStatusFile } from '@/lib/api/git';
import { placeKey } from '@/lib/place-key';

const NO_FILES: GitStatusFile[] = [];

export function useRecentFiles(
  port: number,
  projectId: string | null | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
  limit: number,
): GitStatusFile[] {
  const place = placeKey(port, projectId, chatId, draftFolder);
  const [answer, setAnswer] = useState({ place, files: NO_FILES });

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    getGitStatus(port, projectId, folderScope(chatId, draftFolder))
      .then((all) => {
        if (!cancelled) setAnswer({ place, files: all.slice(0, limit) });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ place, files: NO_FILES });
      });
    return () => {
      cancelled = true;
    };
  }, [place, port, projectId, chatId, draftFolder, limit]);

  return projectId && answer.place === place ? answer.files : NO_FILES;
}
