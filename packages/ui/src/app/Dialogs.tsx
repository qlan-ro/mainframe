import { useProjectQuestion } from '@/features/projects/placement/choose-project';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { OpenArtifactAnywhere } from '@/features/projects/page/open-artifact';
import { TagPopoverHost } from '@/features/sessions/TagPopoverHost';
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
      <SpotlightPalette />
      <OpenArtifactAnywhere />
      <DirectoryPickerModal />
      <TagPopoverHost port={port} />
      <ConfirmDialogHost />
      <ShortcutsCheatSheet />
      {!inProjectWorkspace() && <FirstRunTour />}
    </>
  );
}
