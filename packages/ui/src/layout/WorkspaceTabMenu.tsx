import type { ReactNode } from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, ContextMenuItem } from '@/components/ui/context-menu';
import { isFileTab } from '@/store/run-pane-file-tabs';
import type { RunPane, RunTab } from '@/store/run-pane';
import { closeWorkspaceTabs } from '@/store/workspace-tab-actions';

export function WorkspaceTabMenu({ pane, tab, children }: { pane: RunPane; tab: RunTab; children: ReactNode }) {
  const others = pane.tabs.filter((t) => t.id !== tab.id);
  const files = pane.tabs.filter(isFileTab);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem data-testid="workspace-close-tab" onSelect={() => void closeWorkspaceTabs(pane, [tab])}>
          Close
        </ContextMenuItem>
        <ContextMenuItem
          data-testid="workspace-close-others"
          disabled={!others.length}
          onSelect={() => void closeWorkspaceTabs(pane, others)}
        >
          Close others
        </ContextMenuItem>
        <ContextMenuItem
          data-testid="workspace-close-files"
          disabled={!files.length}
          onSelect={() => void closeWorkspaceTabs(pane, files)}
        >
          Close all files
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function fileTitle(tab: RunTab, tabs: RunTab[]) {
  const path = tab.path;
  if (!path || !isFileTab(tab)) return tab.title;
  const parts = path.split('/');
  const others = tabs.filter((t) => t.path && t.path !== path && isFileTab(t));
  for (let n = 1; n < parts.length; n++) {
    const suffix = parts.slice(-n).join('/');
    if (!others.some((t) => t.path?.split('/').slice(-n).join('/') === suffix)) return suffix;
  }
  return path;
}
