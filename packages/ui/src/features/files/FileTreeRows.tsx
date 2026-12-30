import type { RefObject } from 'react';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { StateRow } from '@/features/shared/StateRow';
import { FileTreeNode } from './FileTreeNode';
import { FileTreeScrollContent } from './FileTreeScrollContent';
import { sortEntries } from './file-tree-utils';
import { usePruneFileTreeListing } from './use-file-tree-memory';
import type { Reveal } from './use-file-tree-reveal';
import type { FolderListings } from './use-folder-listings';

interface Props {
  folders: FolderListings;
  changes: WorkingChangeFile[];
  base: string | undefined;
  reveal: Reveal | null;
  visible: boolean;
  activeFilePath: string | null;
  scrollReset: RefObject<number>;
  onFindInFolder: (path: string) => void;
  onRefresh: () => void;
}

export function FileTreeRows({ changes, scrollReset, ...shared }: Props) {
  const { folders } = shared;
  const roots = folders.listings.get('.');
  const failed = folders.failures.get('.');
  usePruneFileTreeListing('.', roots);
  const statuses = new Map(changes.map((file) => [file.path, file.status]));
  const retry = () => folders.load('.');
  return (
    <>
      {!roots?.length && (
        <div className="px-3 py-1">
          {failed ? (
            <StateRow
              state="failed"
              message="Couldn’t load files"
              reason={failed}
              onRetry={retry}
              testId="files-retry"
            />
          ) : roots ? (
            <StateRow state="empty" message="This folder is empty" />
          ) : (
            <StateRow state="loading" message="Loading files…" onRetry={retry} testId="files-retry" />
          )}
        </div>
      )}
      {roots && (
        <SidebarScrollRegion>
          <FileTreeScrollContent scrollReset={scrollReset}>
            {sortEntries(roots).map((entry) => (
              <FileTreeNode key={entry.path} {...shared} statuses={statuses} entry={entry} depth={0} />
            ))}
          </FileTreeScrollContent>
        </SidebarScrollRegion>
      )}
    </>
  );
}
