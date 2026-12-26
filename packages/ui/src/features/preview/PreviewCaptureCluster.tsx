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
        variant={inspectActive ? 'default' : 'ghost'}
        data-testid="preview-toolbar-inspect"
        aria-pressed={inspectActive}
        disabled={!isRunning}
        onClick={onInspectClick}
      >
        Add to message
      </Button>
    </Hint>
  );
}
