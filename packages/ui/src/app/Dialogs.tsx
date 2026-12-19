import { useProjectQuestion } from '@/features/projects/placement/choose-project';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { FindInPathModal } from '@/features/files/FindInPathModal';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { TagPopoverHost } from '@/features/sessions/TagPopoverHost';
import { FilePickerDialog } from '../features/files/FilePickerDialog';
import { ConfirmDialogHost } from '../components/overlays/ConfirmDialogHost';
import { TutorialOverlay } from '../features/tour/TutorialOverlay';
import { useFirstRunTour } from '../features/tour/use-first-run-tour';
import { ShortcutsCheatSheet } from '../features/shortcuts/ShortcutsCheatSheet';

function FirstRunTour() {
  const choosingProject = useProjectQuestion((state) => state.pending !== null);
  return useFirstRunTour() && !choosingProject ? <TutorialOverlay /> : null;
}

export default function Dialogs({ port }: { port: number }) {
  return (
    <>
      <FilePickerDialog />
      <SpotlightPalette />
      <FindInPathModal />
      <DirectoryPickerModal />
      <TagPopoverHost port={port} />
      <ConfirmDialogHost />
      <ShortcutsCheatSheet />
      {!inProjectWorkspace() && <FirstRunTour />}
    </>
  );
}
