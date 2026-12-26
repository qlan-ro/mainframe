import { useRef, useState } from 'react';
import { usePreviewLifecycle } from './use-preview-lifecycle';
import { usePreviewGeometry } from './use-preview-geometry';
import { usePreviewVisibility } from './use-preview-visibility';
import { usePreviewOcclusion } from './use-preview-occlusion';
import { usePreviewCapture } from './use-preview-capture';
import { useTunnelFallback } from './use-tunnel-fallback';
import { readScoped, resolvePreviewUrl } from './resolve-preview-url';
import { PreviewToolbar } from './PreviewToolbar';
import { PreviewBodyState } from './PreviewBodyState';
import { ConsolePane } from '@/features/run/ConsolePane';
import { CaptureAnnotationPopover } from './CaptureAnnotationPopover';
import { mfToast } from '@/lib/toast';
import { useSandboxStore } from '@/store/sandbox';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { startLaunchConfig, stopLaunchConfig } from '@/lib/api/launch';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';

interface PreviewInstanceProps {
  tabId: string;
  config?: string;
  visible: boolean;
  scopeKey?: string;
  port?: number | null;
  projectId?: string;
}

export function PreviewInstance({ tabId, config, visible, scopeKey, port: portProp, projectId }: PreviewInstanceProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  // Launch calls must target the RESOLVED daemon port (not a hardcoded default)
  // and carry the active chat, or the folder picked before there is one: that
  // folder's launch.json is where preview configs live. Without either the daemon
  // takes the project root, which 404s ("config not found").
  const daemonPort = useDaemonPort();
  const identity = useActiveIdentity();
  const { chatId, draftFolder } = identity;
  const scope = folderScope(chatId, draftFolder);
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

  const { handle, pendingTunnel } = usePreviewLifecycle({
    status,
    port,
    resolvedUrl,
    anchorRef,
    containerRef,
    projectId: effectiveProjectId,
    device,
  });
  usePreviewGeometry({ handle, anchorRef, containerRef, active: visible, mounted: handle !== null });
  // Hide the native webview only while a DOM overlay actually overlaps it (it
  // composites above the DOM, so popovers/dialogs/CMD-F would be clipped behind
  // it otherwise). Electron's <webview> stacks in the DOM so no hiding is needed
  // there; skip the MutationObserver entirely when compositesAboveDom is false.
  const occluded = usePreviewOcclusion(anchorRef, status === 'running' && (handle?.compositesAboveDom ?? false));
  const [, setOverlayMounted] = usePreviewVisibility(handle, visible, occluded);

  const {
    pendingCaptures,
    regionSelectActive,
    annotationPopoverOpen,
    annotationBackdrop,
    inspectActive,
    onCaptureClick,
    onRegionClick,
    onInspectClick,
    onAnnotationChange,
    onAnnotationSubmit,
    onAnnotationCancel,
  } = usePreviewCapture(handle, setOverlayMounted);

  function handleStart() {
    if (!config) return;
    if (!effectiveProjectId) {
      console.warn('[preview] start blocked — no active projectId', {
        config,
        chatId,
        propProjectId: projectId,
        hookProjectId: identity.projectId,
      });
      mfToast.error('Cannot start: no active project context');
      return;
    }
    startLaunchConfig(daemonPort, effectiveProjectId, config, scope).catch((e) => {
      mfToast.error(`Failed to start "${config}": ${e instanceof Error ? e.message : String(e)}`);
      console.warn('[preview] start failed', e);
    });
  }

  function handleStop() {
    if (!config || !effectiveProjectId) return;
    stopLaunchConfig(daemonPort, effectiveProjectId, config, scope).catch((e) => {
      mfToast.error(`Failed to stop "${config}"`);
      console.warn('[preview] stop', e);
    });
  }

  async function handleRestart() {
    if (!config || !effectiveProjectId) return;
    try {
      await stopLaunchConfig(daemonPort, effectiveProjectId, config, scope);
      await startLaunchConfig(daemonPort, effectiveProjectId, config, scope);
    } catch (e) {
      mfToast.error(`Failed to restart "${config}": ${e instanceof Error ? e.message : String(e)}`);
      console.warn('[preview] restart', e);
    }
  }

  return (
    <div
      data-testid={`preview-instance-${tabId}`}
      className="absolute inset-0 flex flex-col"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      <PreviewToolbar
        // The address the preview really loads: localhost on a local daemon,
        // the tunnel on a remote one. Open in browser reads it until the
        // webview reports its first navigation, so it must never be the remote
        // machine's localhost (#438). Null while a remote tunnel is pending —
        // the toolbar's actions wait for it.
        seedUrl={resolvedUrl}
        status={status}
        device={device}
        onDeviceChange={setDevice}
        onRun={handleStart}
        onStop={handleStop}
        onRestart={handleRestart}
        onCaptureClick={onCaptureClick}
        onRegionClick={onRegionClick}
        onInspectClick={onInspectClick}
        inspectActive={inspectActive}
        regionActive={regionSelectActive}
        handle={handle}
      />
      <div ref={containerRef} className="relative min-h-0 flex-1">
        <PreviewBodyState
          status={status}
          configName={config}
          port={port}
          device={device}
          inspectActive={inspectActive}
          anchorRef={anchorRef}
          onStart={handleStart}
          tunnelPending={pendingTunnel}
          tunnelFailed={tunnelFailed}
          tunnelError={tunnelError}
        />
        {annotationBackdrop && (
          <img
            data-testid="preview-annotation-backdrop"
            src={annotationBackdrop}
            alt=""
            className="pointer-events-none absolute inset-0 z-40 h-full w-full object-contain"
          />
        )}
      </div>
      {config && <ConsolePane scopeKey={scopeKey ?? ''} processName={config} variant="drawer" />}

      {annotationPopoverOpen && (
        <CaptureAnnotationPopover
          captures={pendingCaptures}
          onAnnotationChange={onAnnotationChange}
          onSubmit={onAnnotationSubmit}
          onCancel={onAnnotationCancel}
        />
      )}
    </div>
  );
}
