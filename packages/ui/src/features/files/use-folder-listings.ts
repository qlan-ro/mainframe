import { useCallback, useRef, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import { errorMessage } from '@/lib/error-message';
import type { FileTreeListings } from '@/store/files';

interface Listed {
  listings: FileTreeListings;
  /** Why the last read of a folder failed. */
  failures: ReadonlyMap<string, string>;
}

export interface FolderListings extends Listed {
  load: (path: string) => Promise<void>;
  /** Changes when every open folder should be read again. */
  revision: number;
  refresh: () => void;
  /** Takes over listings that were read elsewhere. */
  merge: (listings: FileTreeListings) => void;
}

interface Place {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
}

/** What each folder of the tree holds. A folder keeps its rows on screen while it is read again. */
export function useFolderListings({ port, projectId, chatId, draftFolder }: Place): FolderListings {
  const [listed, setListed] = useState<Listed>({ listings: new Map(), failures: new Map() });
  const [revision, setRevision] = useState(0);
  const reads = useRef(new Map<string, number>());

  const merge = useCallback((next: FileTreeListings) => {
    setListed(({ listings, failures }) => {
      const failing = new Map(failures);
      for (const path of next.keys()) failing.delete(path);
      return { listings: new Map([...listings, ...next]), failures: failing };
    });
  }, []);

  const startRead = useCallback((path: string) => {
    const read = (reads.current.get(path) ?? 0) + 1;
    reads.current.set(path, read);
    return () => reads.current.get(path) === read;
  }, []);

  const load = useCallback(
    async (path: string) => {
      const isLatest = startRead(path);
      try {
        const entries: FileTreeEntry[] = await getFileTree(port, projectId, path, folderScope(chatId, draftFolder));
        if (isLatest()) merge(new Map([[path, entries]]));
      } catch (error) {
        if (!isLatest()) return;
        console.warn('[FileTree] failed to load', path, error);
        const reason = errorMessage(error);
        setListed((previous) => ({ ...previous, failures: new Map(previous.failures).set(path, reason) }));
      }
    },
    [startRead, merge, port, projectId, chatId, draftFolder],
  );

  const refresh = useCallback(() => {
    void load('.');
    setRevision((count) => count + 1);
  }, [load]);

  const mergeNewer = useCallback(
    (next: FileTreeListings) => {
      for (const path of next.keys()) startRead(path);
      merge(next);
    },
    [startRead, merge],
  );

  return { ...listed, load, revision, refresh, merge: mergeNewer };
}
