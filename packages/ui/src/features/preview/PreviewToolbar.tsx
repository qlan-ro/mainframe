import type { LaunchProcessStatus, PreviewHandle } from '@qlan-ro/mainframe-types';
import { PreviewUrlBar } from './PreviewUrlBar';
import { PreviewDeviceToggle } from './PreviewDeviceToggle';
import { PreviewCaptureCluster } from './PreviewCaptureCluster';

interface PreviewToolbarProps {
  /** The address the URL bar shows until the webview navigates elsewhere. */
  seedUrl: string | null;
  status: LaunchProcessStatus | null;
  device: 'desktop' | 'mobile';
  onDeviceChange: (d: 'desktop' | 'mobile') => void;
  onInspectClick: () => void;
  inspectActive: boolean;
  handle?: PreviewHandle | null;
}

export function PreviewToolbar({
  seedUrl,
  status,
  device,
  onDeviceChange,
  onInspectClick,
  inspectActive,
  handle = null,
}: PreviewToolbarProps) {
  const isRunning = status === 'running';

  return (
    <div
      data-testid="preview-toolbar"
      className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border bg-background px-2"
    >
      <PreviewUrlBar handle={handle} seedUrl={seedUrl} enabled={isRunning} />
      <PreviewDeviceToggle device={device} onChange={onDeviceChange} />
      <PreviewCaptureCluster isRunning={isRunning} inspectActive={inspectActive} onInspectClick={onInspectClick} />
    </div>
  );
}
