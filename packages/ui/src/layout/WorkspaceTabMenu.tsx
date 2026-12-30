import type { ReactNode } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  ContextMenuItem,
  ContextMenuShortcut,
} from '@/components/ui/context-menu';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { isFileTab } from '@/store/run-pane-file-tabs';
import type { RunPane, RunTab } from '@/store/run-pane';
import { useLayoutStore } from '@/store/layout';
import { closeWorkspaceTabs } from '@/store/workspace-tab-actions';

/** The Mac menu bar owns ⌘W, so no other platform has it and the shortcut list can't rebind it. */
export function closeTabChord(pane: RunPane, tab: RunTab): string | null {
  return tab.id === pane.active && isMacPlatform() ? '⌘W' : null;
}

export function WorkspaceTabMenu({ pane, tab, children }: { pane: RunPane; tab: RunTab; children: ReactNode }) {
  const others = pane.tabs.filter((t) => t.id !== tab.id);
  const files = pane.tabs.filter(isFileTab);
  const chord = closeTabChord(pane, tab);
  const keepTab = useLayoutStore((s) => s.keepTab);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {tab.mode === 'preview' && (
          <ContextMenuItem data-testid="workspace-keep-tab" onSelect={() => keepTab(tab.id)}>
            Keep open
          </ContextMenuItem>
        )}
        <ContextMenuItem data-testid="workspace-close-tab" onSelect={() => void closeWorkspaceTabs(pane, [tab])}>
          Close
          {chord && <ContextMenuShortcut>{chord}</ContextMenuShortcut>}
        </ContextMenuItem>
        <ContextMenuItem
          data-testid="workspace-close-others"
          disabledReason={others.length ? undefined : 'No other tab is open'}
          onSelect={() => void closeWorkspaceTabs(pane, others)}
        >
          Close others
        </ContextMenuItem>
        <ContextMenuItem
          data-testid="workspace-close-files"
          disabledReason={files.length ? undefined : 'No file is open'}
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
