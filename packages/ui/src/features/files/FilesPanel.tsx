import { useWorkingChanges } from '@/features/review/use-working-changes';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { FileTree } from './FileTree';

/** The Files side of the right column. */
export function FilesPanel() {
  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const changes = useWorkingChanges({ port, projectId, chatId, draftFolder, withBranch: false });
  return (
    <div data-testid="workspace-files-panel" className="flex min-h-0 flex-1 flex-col">
      {!projectId ? (
        <div className="px-4.5 py-4 text-meta/[1.45] text-muted-foreground">Open a session to browse its files.</div>
      ) : (
        <FileTree
          port={port}
          projectId={projectId}
          chatId={chatId}
          draftFolder={draftFolder}
          changes={changes.files}
          refreshChanges={changes.refetch}
        />
      )}
    </div>
  );
}
