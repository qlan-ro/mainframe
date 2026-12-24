/**
 * The title bar's update button. It renders nothing unless Mainframe has an update to download or
 * install, or a provider CLI has one, in which case it opens `UpdateMenu`. A failed app update
 * shows in Settings › About.
 */
import { Download, RefreshCw } from 'lucide-react';
import type { UpdateStatus } from '@qlan-ro/mainframe-types';
import { useHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { useProviderCliUpdates } from '@/store/cli-update';
import { TitleBarButton } from './TitleBarButton';
import { UpdateDot, UpdateMenu } from './UpdateMenu';

function updateHint(status: UpdateStatus): string | null {
  switch (status.state) {
    case 'available':
      return `Version ${status.version} is available. Download it now — it installs on restart.`;
    case 'downloading':
      return `Downloading the update… ${Math.round(status.percent)}%`;
    case 'downloaded':
      return `Restart Mainframe to finish installing version ${status.version}.`;
    default:
      return null;
  }
}

export function UpdateButton() {
  const host = useHost();
  const status = useAppUpdate((s) => s.status);
  const clis = useProviderCliUpdates();
  const hint = updateHint(status);

  const handleClick = () => {
    if (status.state === 'available') void host.updates.download();
    else if (status.state === 'downloaded') host.updates.install();
  };

  if (clis.length > 0) {
    return <UpdateMenu app={status} appHint={hint} onAppAction={handleClick} clis={clis} />;
  }
  if (hint == null) return null;

  const Icon = status.state === 'downloaded' ? RefreshCw : Download;
  return (
    <TitleBarButton
      testId="title-bar-update"
      label={hint}
      className="relative"
      // aria-disabled, not disabled: a disabled button swallows the pointer events its own hint needs.
      aria-disabled={status.state === 'downloading'}
      onClick={handleClick}
    >
      <Icon className="size-4" />
      <UpdateDot />
    </TitleBarButton>
  );
}
