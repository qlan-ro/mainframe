import { render } from '@testing-library/react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { FilePickerDialog } from '@/features/files/FilePickerDialog';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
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

export function mount() {
  render(
    <DaemonPortProvider port={4321}>
      <TooltipProvider>
        <TitleBarWorkspace />
        <Bodies />
        <DirectoryPickerModal />
        <SpotlightPalette />
        <FilePickerDialog />
        <Toaster />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}
