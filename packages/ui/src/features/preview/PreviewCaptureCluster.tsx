import { PickButton } from '@/features/shared/PickButton';

export function PreviewCaptureCluster({
  isRunning,
  inspectActive,
  onInspectClick,
}: {
  isRunning: boolean;
  inspectActive: boolean;
  onInspectClick: () => void;
}) {
  return (
    <PickButton
      hint="Click an element, drag a region or press Enter for the page. Escape to finish."
      testId="preview-toolbar-inspect"
      active={inspectActive}
      disabledReason={isRunning ? undefined : 'Start the server first'}
      onClick={onInspectClick}
    />
  );
}
