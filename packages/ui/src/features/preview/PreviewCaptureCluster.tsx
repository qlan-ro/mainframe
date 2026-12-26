import { Crosshair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';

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
    <Hint label="Click an element, drag a region or press Enter for the page. Escape to finish.">
      <Button
        size="xs"
        variant="outline"
        className={inspectActive ? 'text-primary' : undefined}
        data-testid="preview-toolbar-inspect"
        aria-pressed={inspectActive}
        disabledReason={isRunning ? undefined : 'Start the server first'}
        onClick={onInspectClick}
      >
        <Crosshair />
        Add to message
      </Button>
    </Hint>
  );
}
