import { setConsoleDrawerOpen } from '../run/console-drawer';
import { useEffect, useRef, useState } from 'react';
import { usePreviewCapture } from './use-preview-capture';
import { useTunnelFallback } from './use-tunnel-fallback';
import { readScoped, resolvePreviewUrl } from './resolve-preview-url';
import { usePhoneWidth, type Device } from './use-phone-width';
import { PageFrame } from './PageFrame';
import { PreviewBodyState } from './PreviewBodyState';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ConsoleDrawer } from '@/features/run/ConsoleDrawer';
import type { LaunchRef } from '@/features/run/LaunchOutput';
import { useLaunchProcess } from '@/features/run/use-launch-process';
import { useSandboxStore } from '@/store/sandbox';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { PageView } from '@/lib/host/PageView';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import type { LaunchProcessStatus, WebPage } from '@qlan-ro/mainframe-types';

interface PreviewInstanceProps {
  tabId: string;
  config?: string;
  visible: boolean;
  scopeKey?: string;
  port?: number | null;
  projectId?: string;
}

export function PreviewInstance({ tabId, config, visible, scopeKey, port: portProp, projectId }: PreviewInstanceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const identity = useActiveIdentity();
  // projectId arrives as a prop (WorkspaceSurface), but fall back to the live active
  // identity so a launch never silently no-ops on an undefined prop.
  const effectiveProjectId = projectId ?? identity.projectId;

  // Scoped like the daemon's launch registry: a same-named config in another
  // project or worktree is a different process.
  const status = useSandboxStore((s): LaunchProcessStatus | null =>
    config ? readScoped(s.processStatuses, scopeKey, config) : null,
  );

  const port = portProp ?? null;
  const isLocal = useDaemonIsLocal();
  const tunnelUrls = useSandboxStore((s) => s.tunnelUrls);
  const tunnelErrors = useSandboxStore((s) => s.tunnelErrors);
  const { resolvedUrl, tunnelError } = resolvePreviewUrl(isLocal, port, config, scopeKey, tunnelUrls, tunnelErrors);
  const { tunnelFailed } = useTunnelFallback({ isLocal, status, resolvedUrl, tunnelError, config, scopeKey });

  const live = status === 'running' && port !== null;
  const [page, setPage] = useState<WebPage | null>(null);
  const { pointing, note } = usePreviewCapture(page, visible);
  const { start, restart } = useLaunchProcess(config, effectiveProjectId);
  const phoneWidth = usePhoneWidth(containerRef, device);

  useEffect(() => {
    if (config && status === 'failed') setConsoleDrawerOpen(scopeKey ?? '', config, true);
  }, [config, scopeKey, status]);

  return (
    <div
      data-testid={`preview-instance-${tabId}`}
      className="absolute inset-0 flex flex-col"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      <PageFrame
        testId="preview-toolbar"
        // The address the preview really loads: localhost on a local daemon,
        // the tunnel on a remote one. Open in browser reads it until the
        // webview reports its first navigation, so it must never be the remote
        // machine's localhost (#438). Null while a remote tunnel is pending:
        // the actions wait for it.
        address={{ seedUrl: resolvedUrl, enabled: status === 'running' }}
        handle={page}
        device={device}
        onDeviceChange={setDevice}
        pointing={pointing}
        menu={config && <LaunchRows scopeKey={scopeKey ?? ''} processName={config} restart={restart} />}
        facts={[]}
        foot={config && <ConsoleDrawer scopeKey={scopeKey ?? ''} processName={config} end={phoneWidth} />}
      >
        <div ref={containerRef} className="relative min-h-0 flex-1">
          <PreviewBodyState
            status={status}
            configName={config}
            port={port}
            page={
              <PageView
                url={live ? resolvedUrl : null}
                projectId={effectiveProjectId}
                device={device}
                visible={visible}
                onPage={setPage}
              >
                {note}
              </PageView>
            }
            onStart={() => void start()}
            onRestart={restart}
            tunnelPending={live && resolvedUrl === null}
            tunnelFailed={tunnelFailed}
            tunnelError={tunnelError}
          />
        </div>
      </PageFrame>
    </div>
  );
}

function LaunchRows({ scopeKey, processName, restart }: LaunchRef & { restart: () => Promise<void> }) {
  const status = useSandboxStore((s) => s.processStatuses[scopeKey]?.[processName]);
  const clear = useSandboxStore((s) => s.clearLogsForProcess);
  return (
    <>
      <DropdownMenuItem
        data-testid="run-console-restart"
        disabledReason={status === 'running' ? undefined : 'Start the server first'}
        onSelect={() => void restart()}
      >
        Restart
      </DropdownMenuItem>
      <DropdownMenuItem data-testid="run-console-clear" onSelect={() => clear(scopeKey, processName)}>
        Clear output
      </DropdownMenuItem>
    </>
  );
}
