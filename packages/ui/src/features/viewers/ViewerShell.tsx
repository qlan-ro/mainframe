import { useContext, type ComponentProps, type ReactNode } from 'react';
import { CommentsButton } from '@/features/workspace-tab/CommentsButton';
import { FileMenu } from '@/features/workspace-tab/FileMenu';
import { KeptFile } from './kept-file';
import { TabFrame } from '@/features/workspace-tab/TabFrame';

interface ViewerShellProps extends Omit<ComponentProps<typeof TabFrame>, 'menu' | 'testId' | 'foot'> {
  path: string;
  /** More items for its … menu. */
  menuItems?: ReactNode;
}

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The two lines of a tab that shows a file: its folder comes first in the facts, its comments last. */
export function ViewerShell({ path, facts, end, menuItems, ...frame }: ViewerShellProps) {
  const kept = useContext(KeptFile);
  const both: ReactNode = (
    <>
      {end}
      <CommentsButton />
    </>
  );
  return (
    <TabFrame
      {...frame}
      testId="viewer-shell"
      menu={<FileMenu path={kept ?? path}>{menuItems}</FileMenu>}
      facts={[kept ? 'Kept from the worktree' : folderOf(path), ...facts]}
      end={both}
    />
  );
}
