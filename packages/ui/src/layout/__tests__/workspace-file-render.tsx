import { render } from '@testing-library/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { FilesPanel } from '@/features/files/FilesPanel';
import { shownSide, useRightColumn } from '@/store/right-column';
import { TitleBarWorkspace } from '../TitleBarWorkspace';
import { WorkspaceEmptyState } from '../WorkspaceEmptyState';
import { EditorTabBody } from '../surfaces/EditorTabBody';
import { useScopedRun } from '../surfaces/use-scoped-run';

function Bodies() {
  const { run } = useScopedRun();
  if (!run) return <WorkspaceEmptyState />;
  return run.panes.map((pane) => {
    const tab = pane.tabs.find((t) => t.id === pane.active)!;
    return tab.path && <EditorTabBody key={tab.id} tab={tab} />;
  });
}

function Files() {
  return useRightColumn(shownSide) === 'files' && <FilesPanel />;
}

export function mount() {
  render(
    <DaemonPortProvider port={4321}>
      <TooltipProvider>
        <TitleBarWorkspace />
        <Bodies />
        <Files />
        <DirectoryPickerModal />
        <SpotlightPalette />
        <Toaster />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}
