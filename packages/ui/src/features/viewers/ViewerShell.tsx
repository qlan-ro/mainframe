import type { ComponentProps, ReactNode } from 'react';
import { CommentsButton } from '@/features/workspace-tab/CommentsButton';
import { FileMenu } from '@/features/workspace-tab/FileMenu';
import { TabFrame } from '@/features/workspace-tab/TabFrame';

interface ViewerShellProps extends Omit<ComponentProps<typeof TabFrame>, 'menu' | 'testId' | 'foot'> {
  path: string;
}

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The two lines of a tab that shows a file: its folder comes first in the facts, its comments last. */
export function ViewerShell({ path, facts, end, ...frame }: ViewerShellProps) {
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
      menu={<FileMenu path={path} />}
      facts={[folderOf(path), ...facts]}
      end={both}
    />
  );
}
