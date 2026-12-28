import { useWorkingChanges } from '@/features/review/use-working-changes';
import type { CSSProperties } from 'react';
import { Sidebar } from '@/components/ui/sidebar';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { FileTree } from './FileTree';

export function WorkspaceFilesPanel() {
  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const scopeKey = useActiveBasesStore((s) => s.scopeKey);
  const open = useWorkspaceFilesPanel((s) => isWorkspaceFilesPanelOpen(s.openByScope, scopeKey));
  const changes = useWorkingChanges({ port, projectId, chatId, draftFolder, enabled: open, withBranch: false });

  return (
    <Sidebar
      side="right"
      collapsible="offcanvas"
      style={{ '--sidebar-width': '224px', '--sidebar': 'var(--background)' } as CSSProperties}
    >
      <div data-testid={open ? 'workspace-files-panel' : undefined} className="flex min-h-0 flex-1 flex-col">
        {!projectId ? (
          <div className="px-3 py-4 text-meta/[1.45] text-muted-foreground">Open a session to browse its files.</div>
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
    </Sidebar>
  );
}
